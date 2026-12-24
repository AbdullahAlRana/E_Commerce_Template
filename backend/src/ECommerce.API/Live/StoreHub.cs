using ECommerce.Application.Common;
using System.Collections.Concurrent;
using System.Security.Claims;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.API.Live;

/// <summary>
/// The live connection every open page keeps. It only tells browsers what changed; saving anything, chat messages included,
/// goes through the normal API with its checks. Shoppers don't need an account to connect.
/// </summary>
public sealed class StoreHub(LivePresence presence, IChatService chat, ECommerce.Infrastructure.Persistence.AppDbContext db) : Hub
{
    private const string ProductKey = "product", GuestKey = "guest";
    private string? UserId => Context.User?.FindFirstValue(ClaimTypes.NameIdentifier) ?? Context.User?.FindFirstValue(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub);
    private bool Can(string permission) => Context.User?.Can(permission) == true;

    public override async Task OnConnectedAsync()
    {
        if (UserId is { } id)
        {
            var allowed = await db.Users.Where(u => u.Id == id).Select(u => u.Permissions).FirstOrDefaultAsync();
            presence.SignedIn(Context.ConnectionId, new(id, Context.User?.FindFirstValue(ECommerce.Infrastructure.Services.JwtTokenService.SecurityStampClaim) ?? "", allowed, Context.Abort));
            await JoinAsync(LiveGroups.User(id));
        }
        if (Context.User?.IsStaff() == true)
        {
            await JoinAsync(LiveGroups.Staff);
            if (Can(StaffPermissions.Orders)) await JoinAsync(LiveGroups.OrderStaff);
            if (Can(StaffPermissions.Support)) await JoinAsync(LiveGroups.ChatStaff);
        }
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var wasAvailable = presence.StaffAvailable;
        var left = presence.Leave(Context.ConnectionId);
        if (wasAvailable != presence.StaffAvailable) await Clients.All.SendAsync("staffAvailable", presence.StaffAvailable);
        foreach (var g in left.Where(g => !g.StartsWith(LiveGroups.Staff))) await Clients.Group(LiveGroups.ChatStaff).SendAsync("chatPresence");
        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>A guest's browser shows its secret to receive its own chat, and nobody else's.</summary>
    public async Task JoinChat(string key)
    {
        if (!LiveGroups.IsValidGuestKey(key) || Context.Items.ContainsKey(GuestKey)) return;
        var group = LiveGroups.Guest(LiveGroups.Hash(key));
        Context.Items[GuestKey] = group;
        await JoinAsync(group);
    }

    /// <summary>One product page per connection.</summary>
    public async Task WatchProduct(Guid? productId)
    {
        if (Context.Items.TryGetValue(ProductKey, out var old) && old is string group) await Groups.RemoveFromGroupAsync(Context.ConnectionId, group);
        Context.Items.Remove(ProductKey);
        if (productId is not { } id) return;
        Context.Items[ProductKey] = LiveGroups.Product(id);
        await Groups.AddToGroupAsync(Context.ConnectionId, LiveGroups.Product(id));
    }

    public bool IsStaffAvailable() => presence.StaffAvailable;

    /// <summary>Staff count as available for chat while the Studio is open.</summary>
    [Authorize(Policy = "perm:support")]
    public async Task SetAvailable(bool available)
    {
        var before = presence.StaffAvailable;
        presence.SetAvailable(Context.ConnectionId, available);
        if (before != presence.StaffAvailable) await Clients.All.SendAsync("staffAvailable", presence.StaffAvailable);
    }

    public Task Typing() => (UserId is { } id ? LiveGroups.User(id) : Context.Items.TryGetValue(GuestKey, out var g) ? g as string : null) is { } group
        ? Clients.Group(LiveGroups.ChatStaff).SendAsync("chatTyping", presence.ConversationOf(group)) : Task.CompletedTask;

    [Authorize(Policy = "perm:support")]
    public async Task TypingTo(Guid conversationId)
    {
        if (presence.GroupOf(conversationId) is not { } group)
        {
            var c = await chat.GetConversationAsync(conversationId);
            if (c?.UserId == null) return; // a guest's address is known from their latest message
            group = LiveGroups.User(c.UserId);
            presence.Remember(conversationId, group);
        }
        await Clients.Group(group).SendAsync("staffTyping");
    }

    private async Task JoinAsync(string group)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, group);
        presence.Join(Context.ConnectionId, group);
        if (!group.StartsWith(LiveGroups.Staff)) await Clients.Group(LiveGroups.ChatStaff).SendAsync("chatPresence");
    }
}

/// <summary>Who is connected to this server.</summary>
public sealed class LivePresence : ILivePresence
{
    private readonly Lock _lock = new();
    private readonly Dictionary<string, HashSet<string>> _byConnection = [];
    private readonly Dictionary<string, int> _count = [];
    private readonly HashSet<string> _available = [];
    private readonly ConcurrentDictionary<string, Session> _sessions = new();

    /// <param name="Stamp">The account's security stamp when the connection opened.</param>
    public sealed record Session(string UserId, string Stamp, string? Permissions, Action Close);
    public void SignedIn(string connection, Session session) => _sessions[connection] = session;
    public IReadOnlyCollection<Session> Sessions => [.. _sessions.Values];
    private readonly ConcurrentDictionary<Guid, string> _groups = new();
    private readonly ConcurrentDictionary<string, Guid> _conversations = new();

    public bool IsOnline(string group) { lock (_lock) return _count.ContainsKey(group); }
    public bool StaffAvailable { get { lock (_lock) return _available.Count > 0; } }
    public void SetAvailable(string connection, bool on) { lock (_lock) { if (on) _available.Add(connection); else _available.Remove(connection); } }

    public void Join(string connection, string group)
    {
        lock (_lock)
        {
            if (!_byConnection.TryGetValue(connection, out var mine)) _byConnection[connection] = mine = [];
            if (mine.Add(group)) _count[group] = _count.GetValueOrDefault(group) + 1;
        }
    }
    public IReadOnlyCollection<string> Leave(string connection)
    {
        _sessions.TryRemove(connection, out _);
        lock (_lock)
        {
            _available.Remove(connection);
            if (!_byConnection.Remove(connection, out var mine)) return [];
            foreach (var g in mine) if (--_count[g] == 0) { _count.Remove(g); if (_conversations.TryRemove(g, out var id)) _groups.TryRemove(id, out _); }
            return mine;
        }
    }

    /// <summary>Links a conversation to a connected customer, for "is typing". Forgotten when they leave.</summary>
    public void Remember(Guid conversation, string group) { if (!IsOnline(group)) return; _groups[conversation] = group; _conversations[group] = conversation; }
    public string? GroupOf(Guid conversation) => _groups.GetValueOrDefault(conversation);
    public Guid? ConversationOf(string group) => _conversations.TryGetValue(group, out var id) ? id : null;
}
