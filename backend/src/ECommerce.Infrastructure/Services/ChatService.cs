using System.Linq.Expressions;
using System.Text.Encodings.Web;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Chat;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace ECommerce.Infrastructure.Services;

public class ChatService(AppDbContext db, ILivePresence presence, IEmailSender email, IStoreSettingsService settings, IConfiguration config, ILogger<ChatService> log) : IChatService
{
    private const int PageLength = 40;
    private static readonly TimeSpan KeepGuests = TimeSpan.FromDays(180);

    private static readonly Expression<Func<ChatMessage, ChatMessageDto>> ToDto = m => new ChatMessageDto
    {
        Id = m.Id, ConversationId = m.ConversationId, ClientId = m.ClientId, FromStaff = m.FromStaff, SenderName = m.SenderName, Text = m.Text,
        TopicKind = m.TopicKind, TopicLabel = m.TopicLabel, TopicRef = m.TopicRef, CreatedAt = m.CreatedAt
    };

    // ------------------------------------------------------------------ customer

    public async Task<CustomerChatDto?> GetMineAsync(ChatCustomer who, CancellationToken ct = default)
    {
        var c = await FindAsync(who, ct);
        if (c == null) return null;
        var page = await PageAsync(c.Id, null, ct);
        return new CustomerChatDto { Id = c.Id, IsClosed = c.IsClosed, Unread = c.UnreadByCustomer, SeenByStaff = c.UnreadByStaff == 0, Messages = page.Messages, HasMore = page.HasMore };
    }

    public async Task<ChatPageDto> GetMineOlderAsync(ChatCustomer who, DateTime before, CancellationToken ct = default)
        => await FindAsync(who, ct) is { } c ? await PageAsync(c.Id, before, ct) : new ChatPageDto();

    public async Task ReadAsync(ChatCustomer who, CancellationToken ct = default)
    {
        if (await FindAsync(who, ct) is { UnreadByCustomer: > 0 } c)
            await db.ChatConversations.Where(x => x.Id == c.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.UnreadByCustomer, 0), ct);
    }

    public async Task<ChatMessageDto> SendAsync(ChatCustomer who, SendChatRequest r, CancellationToken ct = default)
    {
        var text = Clean(r.Text);
        var c = await FindAsync(who, ct) ?? await StartAsync(who, r, ct);
        var message = new ChatMessage { ConversationId = c.Id, ClientId = r.ClientId, SenderUserId = who.UserId, SenderName = c.CustomerName, Text = text };
        if (r.ProductId is { } productId && await db.Products.AsNoTracking().Where(p => p.Id == productId && p.IsActive && !p.IsDeleted).Select(p => new { p.Name, p.Slug }).FirstOrDefaultAsync(ct) is { } product)
            (message.TopicKind, message.TopicLabel, message.TopicRef) = ("product", product.Name, product.Slug);
        // Only the customer's own order can be attached.
        else if (r.OrderId is { } orderId && who.UserId != null && await db.Orders.AsNoTracking().Where(o => o.Id == orderId && o.UserId == who.UserId && o.PosTransactionId == null).Select(o => o.OrderNumber).FirstOrDefaultAsync(ct) is { } number)
            (message.TopicKind, message.TopicLabel, message.TopicRef) = ("order", number, orderId.ToString());
        return (await AddAsync(message, null, ct)).Message;
    }

    /// <summary>Finds this customer's conversation. After signing in, what they wrote as a guest moves to their account.</summary>
    private async Task<ChatConversation?> FindAsync(ChatCustomer who, CancellationToken ct)
    {
        var hash = LiveGroups.IsValidGuestKey(who.GuestKey) ? LiveGroups.Hash(who.GuestKey!) : null;
        var guest = hash == null ? null : await db.ChatConversations.AsNoTracking().FirstOrDefaultAsync(c => c.GuestKeyHash == hash, ct);
        if (who.UserId == null) return guest;
        var mine = await db.ChatConversations.AsNoTracking().FirstOrDefaultAsync(c => c.UserId == who.UserId, ct);
        if (guest == null) return mine;
        if (mine == null)
        {
            var user = await db.Users.AsNoTracking().Where(u => u.Id == who.UserId).Select(u => new { Name = (u.FirstName + " " + u.LastName).Trim(), u.Email }).FirstAsync(ct);
            try
            {
                await db.ChatConversations.Where(c => c.Id == guest.Id).ExecuteUpdateAsync(s => s
                    .SetProperty(c => c.UserId, who.UserId).SetProperty(c => c.GuestKeyHash, (string?)null)
                    .SetProperty(c => c.CustomerName, user.Name == "" ? "Customer" : user.Name).SetProperty(c => c.CustomerEmail, user.Email), ct);
            }
            catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation) { /* another tab did this first */ }
        }
        else
        {
            await InTransactionAsync(async () =>
            {
                await db.ChatMessages.Where(m => m.ConversationId == guest.Id).ExecuteUpdateAsync(s => s.SetProperty(m => m.ConversationId, mine.Id), ct);
                await db.ChatConversations.Where(c => c.Id == guest.Id).ExecuteDeleteAsync(ct);
                var last = await db.ChatMessages.AsNoTracking().Where(m => m.ConversationId == mine.Id).OrderByDescending(m => m.CreatedAt).FirstOrDefaultAsync(ct);
                if (last == null) return;
                await db.ChatConversations.Where(c => c.Id == mine.Id).ExecuteUpdateAsync(s => s
                    .SetProperty(c => c.LastMessageAt, last.CreatedAt).SetProperty(c => c.LastMessagePreview, Preview(last.Text)).SetProperty(c => c.LastMessageFromStaff, last.FromStaff)
                    .SetProperty(c => c.IsClosed, c => c.IsClosed && guest.IsClosed)
                    .SetProperty(c => c.UnreadByStaff, c => c.UnreadByStaff + guest.UnreadByStaff).SetProperty(c => c.UnreadByCustomer, c => c.UnreadByCustomer + guest.UnreadByCustomer), ct);
            }, ct);
        }
        return await db.ChatConversations.AsNoTracking().FirstOrDefaultAsync(c => c.UserId == who.UserId, ct);
    }

    private async Task<ChatConversation> StartAsync(ChatCustomer who, SendChatRequest r, CancellationToken ct)
    {
        var c = new ChatConversation { LastMessageAt = Now() };
        if (who.UserId != null)
        {
            var user = await db.Users.AsNoTracking().Where(u => u.Id == who.UserId).Select(u => new { Name = (u.FirstName + " " + u.LastName).Trim(), u.Email }).FirstAsync(ct);
            (c.UserId, c.CustomerName, c.CustomerEmail) = (who.UserId, user.Name == "" ? "Customer" : user.Name, user.Email);
        }
        else
        {
            if (!LiveGroups.IsValidGuestKey(who.GuestKey)) throw new InvalidOperationException("Refresh the page to start a chat.");
            c.GuestKeyHash = LiveGroups.Hash(who.GuestKey!);
            c.CustomerName = string.IsNullOrWhiteSpace(r.Name) ? "Guest" : r.Name.Trim();
            c.CustomerEmail = string.IsNullOrWhiteSpace(r.Email) ? null : r.Email.Trim();
        }
        db.ChatConversations.Add(c);
        try { await db.SaveChangesAsync(ct); return c; }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Two first messages at once: both belong to the same conversation.
            db.ChangeTracker.Clear();
            return await FindAsync(who, ct) ?? throw new InvalidOperationException("The chat could not be started. Please try again.");
        }
    }

    // ------------------------------------------------------------------ staff

    public async Task<PagedResult<ConversationDto>> GetConversationsAsync(string filter, string? search, int page, int pageSize, CancellationToken ct = default)
    {
        var q = db.ChatConversations.AsNoTracking().Where(c => c.LastMessagePreview != "");
        q = filter switch { "waiting" => q.Where(c => !c.IsClosed && !c.LastMessageFromStaff), "closed" => q.Where(c => c.IsClosed), "all" => q, _ => q.Where(c => !c.IsClosed) };
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLower();
            q = q.Where(c => c.CustomerName.ToLower().Contains(s) || (c.CustomerEmail != null && c.CustomerEmail.ToLower().Contains(s)) || c.Messages.Any(m => m.Text.ToLower().Contains(s)));
        }
        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(c => c.LastMessageAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PagedResult<ConversationDto> { Items = rows.Select(c => Map(c, new ConversationDto())).ToList(), Page = page, PageSize = pageSize, TotalCount = total };
    }

    public async Task<ConversationDetailDto?> GetConversationAsync(Guid id, CancellationToken ct = default)
    {
        var c = await db.ChatConversations.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (c == null) return null;
        var page = await PageAsync(id, null, ct);
        var dto = Map(c, new ConversationDetailDto { Messages = page.Messages, HasMore = page.HasMore });
        if (c.UserId != null)
            dto.RecentOrders = await db.Orders.AsNoTracking().Where(o => o.UserId == c.UserId && !o.IsDeleted && o.PosTransactionId == null).OrderByDescending(o => o.CreatedAt).Take(5)
                .Select(o => new ChatOrderDto { Id = o.Id, OrderNumber = o.OrderNumber, Status = (int)o.Status, Total = o.Total, CreatedAt = o.CreatedAt }).ToListAsync(ct);
        return dto;
    }

    public Task<ChatPageDto> GetOlderAsync(Guid id, DateTime before, CancellationToken ct = default) => PageAsync(id, before, ct);

    public async Task<ChatMessageDto?> ReplyAsync(Guid id, string staffId, string staffName, StaffChatRequest r, CancellationToken ct = default)
    {
        var text = Clean(r.Text);
        var c = await db.ChatConversations.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (c == null) return null;
        var (message, isNew) = await AddAsync(new ChatMessage { ConversationId = id, ClientId = r.ClientId, FromStaff = true, SenderUserId = staffId, SenderName = staffName, Text = text }, (staffId, staffName), ct);
        // One email per unread stretch, and only when the customer isn't here to see the reply.
        if (isNew && c.UnreadByCustomer == 0 && !presence.IsOnline(LiveGroups.For(c.UserId, c.GuestKeyHash))) await EmailAsync(c, text, ct);
        return message;
    }

    public async Task<bool> ReadByStaffAsync(Guid id, CancellationToken ct = default)
        => await db.ChatConversations.Where(c => c.Id == id && c.UnreadByStaff > 0).ExecuteUpdateAsync(s => s.SetProperty(c => c.UnreadByStaff, 0), ct) > 0;

    public async Task<bool> AssignAsync(Guid id, string? staffId, string? staffName, CancellationToken ct = default)
        => await db.ChatConversations.Where(c => c.Id == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.AssignedToUserId, staffId).SetProperty(c => c.AssignedToName, staffName), ct) > 0;

    public async Task<bool> SetClosedAsync(Guid id, bool closed, CancellationToken ct = default)
        => await db.ChatConversations.Where(c => c.Id == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.IsClosed, closed).SetProperty(c => c.UnreadByStaff, 0), ct) > 0;

    public Task<int> CountWaitingAsync(CancellationToken ct = default) => db.ChatConversations.CountAsync(c => !c.IsClosed && !c.LastMessageFromStaff && c.LastMessagePreview != "", ct);

    public Task<int> CleanUpAsync(CancellationToken ct = default)
    {
        var old = DateTime.UtcNow - KeepGuests;
        return db.ChatConversations.Where(c => c.UserId == null && c.LastMessageAt < old).ExecuteDeleteAsync(ct);
    }

    // ------------------------------------------------------------------ shared

    private async Task<(ChatMessageDto Message, bool IsNew)> AddAsync(ChatMessage message, (string Id, string Name)? staff, CancellationToken ct)
    {
        if (message.ClientId == Guid.Empty) message.ClientId = Guid.NewGuid();
        message.CreatedAt = Now();
        var preview = Preview(message.Text);
        try
        {
            await InTransactionAsync(async () =>
            {
                db.ChangeTracker.Clear();
                db.ChatMessages.Add(message);
                await db.SaveChangesAsync(ct);
                var row = db.ChatConversations.Where(c => c.Id == message.ConversationId);
                if (staff is { } s)
                    await row.ExecuteUpdateAsync(u => u.SetProperty(c => c.LastMessageAt, message.CreatedAt).SetProperty(c => c.LastMessagePreview, preview).SetProperty(c => c.LastMessageFromStaff, true)
                        .SetProperty(c => c.UnreadByCustomer, c => c.UnreadByCustomer + 1).SetProperty(c => c.UnreadByStaff, 0).SetProperty(c => c.IsClosed, false)
                        .SetProperty(c => c.AssignedToUserId, c => c.AssignedToUserId ?? s.Id).SetProperty(c => c.AssignedToName, c => c.AssignedToName ?? s.Name), ct);
                else
                    await row.ExecuteUpdateAsync(u => u.SetProperty(c => c.LastMessageAt, message.CreatedAt).SetProperty(c => c.LastMessagePreview, preview).SetProperty(c => c.LastMessageFromStaff, false)
                        .SetProperty(c => c.UnreadByStaff, c => c.UnreadByStaff + 1).SetProperty(c => c.UnreadByCustomer, 0).SetProperty(c => c.IsClosed, false), ct);
            }, ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // The first attempt did arrive; only its answer got lost.
            db.ChangeTracker.Clear();
            return (await db.ChatMessages.AsNoTracking().Where(m => m.ConversationId == message.ConversationId && m.ClientId == message.ClientId).Select(ToDto).FirstAsync(ct), false);
        }
        return (await db.ChatMessages.AsNoTracking().Where(m => m.Id == message.Id).Select(ToDto).FirstAsync(ct), true);
    }

    private Task InTransactionAsync(Func<Task> work, CancellationToken ct) => db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await work();
        await tx.CommitAsync(ct);
    });

    private async Task<ChatPageDto> PageAsync(Guid id, DateTime? before, CancellationToken ct)
    {
        var q = db.ChatMessages.AsNoTracking().Where(m => m.ConversationId == id);
        if (before is { } b) { var utc = b.ToUniversalTime(); q = q.Where(m => m.CreatedAt < utc); }
        var rows = await q.OrderByDescending(m => m.CreatedAt).Take(PageLength + 1).Select(ToDto).ToListAsync(ct);
        return new ChatPageDto { HasMore = rows.Count > PageLength, Messages = rows.Take(PageLength).Reverse().ToList() };
    }

    private async Task EmailAsync(ChatConversation c, string text, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(c.CustomerEmail)) return;
        try
        {
            var enc = HtmlEncoder.Default;
            var store = (await settings.GetAsync(ct)).StoreName;
            var origin = (config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault() ?? "").TrimEnd('/');
            // A guest's address isn't confirmed, so the reply itself stays in the chat.
            var body = c.UserId == null ? "" : $"<blockquote>{enc.Encode(text)}</blockquote>";
            await email.SendAsync(c.CustomerEmail, $"{store} replied to your message", $"<p>Hi {enc.Encode(c.CustomerName)},</p><p>We’ve answered your chat message.</p>{body}<p><a href=\"{enc.Encode(origin)}/?chat=open\">Open the chat</a>{(c.UserId == null ? " in the browser you wrote from" : "")}</p>", ct);
        }
        catch (Exception e) { log.LogWarning(e, "The customer could not be emailed about a chat reply."); }
    }

    private T Map<T>(ChatConversation c, T d) where T : ConversationDto
    {
        d.Id = c.Id; d.UserId = c.UserId; d.IsGuest = c.UserId == null; d.CustomerName = c.CustomerName; d.CustomerEmail = c.CustomerEmail; d.IsClosed = c.IsClosed;
        d.AssignedToUserId = c.AssignedToUserId; d.AssignedToName = c.AssignedToName; d.LastMessageAt = c.LastMessageAt; d.LastMessagePreview = c.LastMessagePreview; d.LastMessageFromStaff = c.LastMessageFromStaff;
        d.UnreadByStaff = c.UnreadByStaff; d.UnreadByCustomer = c.UnreadByCustomer; d.CreatedAt = c.CreatedAt; d.IsOnline = presence.IsOnline(LiveGroups.For(c.UserId, c.GuestKeyHash));
        return d;
    }

    private static string Clean(string text) => text.Trim() is { Length: > 0 } t ? t : throw new InvalidOperationException("Write a message first.");
    private static string Preview(string text) { var t = text.ReplaceLineEndings(" "); return t.Length <= 120 ? t : t[..119] + "…"; }
    /// <summary>PostgreSQL keeps microseconds, so drop the rest to get the same value back.</summary>
    private static DateTime Now() { var t = DateTime.UtcNow; return t.AddTicks(-(t.Ticks % 10)); }
}
