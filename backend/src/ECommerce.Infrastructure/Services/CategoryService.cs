using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Categories;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

/// <summary>
/// Categories form a tree up to <see cref="CategoryRules.MaxDepth"/> levels deep. The whole tree is small,
/// so it is loaded once per call and walked in memory.
/// </summary>
public class CategoryService : ICategoryService
{
    private readonly ICategoryRepository _repo;
    private readonly IUnitOfWork _uow;
    private readonly AppDbContext _db;

    public CategoryService(ICategoryRepository repo, IUnitOfWork uow, AppDbContext db)
    { _repo = repo; _uow = uow; _db = db; }

    private sealed record Node(Guid Id, string Name, string? Description, string? ImageUrl, Guid? ParentId, bool IsActive);

    private sealed class Tree
    {
        public Dictionary<Guid, Node> ById { get; init; } = new();
        public ILookup<Guid?, Node> Children { get; init; } = Array.Empty<Node>().ToLookup(n => n.ParentId);
        public Dictionary<Guid, int> DirectCounts { get; init; } = new();

        public List<Node> Ancestry(Guid id)
        {
            var path = new List<Node>();
            var seen = new HashSet<Guid>();
            for (Guid? cur = id; cur.HasValue && ById.TryGetValue(cur.Value, out var n) && seen.Add(n.Id); cur = n.ParentId) path.Insert(0, n);
            return path;
        }
        public int Depth(Guid id) => Ancestry(id).Count;
        /// <summary>Levels in the subtree rooted at id (a leaf is 1).</summary>
        public int Height(Guid id) => 1 + Children[id].Select(c => Height(c.Id)).DefaultIfEmpty(0).Max();
        public IEnumerable<Guid> Descendants(Guid id) => Children[id].SelectMany(c => Descendants(c.Id).Prepend(c.Id));
        public int Total(Guid id) => DirectCounts.GetValueOrDefault(id) + Children[id].Sum(c => Total(c.Id));
    }

    private async Task<Tree> LoadAsync(CancellationToken ct)
    {
        var nodes = await _db.Categories.AsNoTracking().Where(c => !c.IsDeleted)
            .Select(c => new Node(c.Id, c.Name, c.Description, c.ImageUrl, c.ParentCategoryId, c.IsActive)).ToListAsync(ct);
        var counts = await _db.Products.AsNoTracking().Where(p => !p.IsDeleted).GroupBy(p => p.CategoryId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        var ids = nodes.Select(n => n.Id).ToHashSet();
        // A parent that was deleted makes its children top level rather than orphaning them.
        var normalized = nodes.Select(n => n.ParentId.HasValue && !ids.Contains(n.ParentId.Value) ? n with { ParentId = null } : n).ToList();
        return new Tree { ById = normalized.ToDictionary(n => n.Id), Children = normalized.ToLookup(n => n.ParentId), DirectCounts = counts };
    }

    private static CategoryDto Map(Tree t, Node n)
    {
        var path = t.Ancestry(n.Id);
        return new CategoryDto
        {
            Id = n.Id, Name = n.Name, Description = n.Description, ImageUrl = n.ImageUrl, IsActive = n.IsActive,
            ParentCategoryId = n.ParentId, ParentCategoryName = n.ParentId.HasValue && t.ById.TryGetValue(n.ParentId.Value, out var p) ? p.Name : null,
            ProductCount = t.DirectCounts.GetValueOrDefault(n.Id), TotalProductCount = t.Total(n.Id),
            Depth = path.Count, ChildCount = t.Children[n.Id].Count(),
            Path = path.Select(x => new CategoryCrumb { Id = x.Id, Name = x.Name }).ToList()
        };
    }

    public async Task<PagedResult<CategoryDto>> GetAllAsync(int page, int pageSize, string? search, bool includeInactive, CancellationToken ct = default)
    {
        var t = await LoadAsync(ct);
        // Tree order: each category followed by its subcategories, so flat lists read naturally.
        var ordered = Flatten(t, null, includeInactive).ToList();
        if (!string.IsNullOrWhiteSpace(search)) ordered = ordered.Where(c => c.Name.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();
        var items = ordered.Skip((page - 1) * pageSize).Take(pageSize).Select(n => Map(t, n)).ToList();
        return new PagedResult<CategoryDto> { Items = items, Page = page, PageSize = pageSize, TotalCount = ordered.Count };
    }

    private static IEnumerable<Node> Flatten(Tree t, Guid? parent, bool includeInactive)
        => t.Children[parent].Where(n => includeInactive || n.IsActive).OrderBy(n => n.Name).SelectMany(n => Flatten(t, n.Id, includeInactive).Prepend(n));

    public async Task<IReadOnlyList<CategoryTreeNode>> GetTreeAsync(bool includeInactive, CancellationToken ct = default)
    {
        var t = await LoadAsync(ct);
        List<CategoryTreeNode> Build(Guid? parent, int depth) => t.Children[parent]
            .Where(n => includeInactive || n.IsActive) // a hidden category hides everything under it
            .OrderBy(n => n.Name)
            .Select(n => new CategoryTreeNode
            {
                Id = n.Id, Name = n.Name, Description = n.Description, ImageUrl = n.ImageUrl, ParentCategoryId = n.ParentId, IsActive = n.IsActive,
                ProductCount = t.DirectCounts.GetValueOrDefault(n.Id), TotalProductCount = t.Total(n.Id), Depth = depth,
                Children = Build(n.Id, depth + 1)
            }).ToList();
        return Build(null, 1);
    }

    public async Task<CategoryDto?> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var t = await LoadAsync(ct);
        return t.ById.TryGetValue(id, out var n) ? Map(t, n) : null;
    }

    public async Task<IReadOnlyList<Guid>> GetWithDescendantsAsync(Guid id, CancellationToken ct = default)
    {
        var t = await LoadAsync(ct);
        return t.ById.ContainsKey(id) ? t.Descendants(id).Prepend(id).ToList() : new List<Guid> { id };
    }

    public async Task<CategoryDto> CreateAsync(CreateCategoryRequest request, CancellationToken ct = default)
    {
        var t = await LoadAsync(ct);
        var name = Validate(t, null, request);
        var c = new Category { Name = name, Description = Clean(request.Description), ImageUrl = Clean(request.ImageUrl), ParentCategoryId = request.ParentCategoryId, IsActive = request.IsActive };
        await _repo.AddAsync(c, ct);
        await _uow.SaveChangesAsync(ct);
        return (await GetByIdAsync(c.Id, ct))!;
    }

    public async Task<CategoryDto?> UpdateAsync(Guid id, UpdateCategoryRequest request, CancellationToken ct = default)
    {
        var c = await _repo.GetByIdAsync(id, ct);
        if (c == null) return null;
        var t = await LoadAsync(ct);
        var name = Validate(t, id, request);
        c.Name = name; c.Description = Clean(request.Description); c.ImageUrl = Clean(request.ImageUrl);
        c.ParentCategoryId = request.ParentCategoryId; c.IsActive = request.IsActive; c.UpdatedAt = DateTime.UtcNow;
        await _uow.SaveChangesAsync(ct);
        return await GetByIdAsync(id, ct);
    }

    public async Task<CategoryDto?> MoveAsync(Guid id, Guid? parentId, CancellationToken ct = default)
    {
        var c = await _repo.GetByIdAsync(id, ct);
        if (c == null) return null;
        var t = await LoadAsync(ct);
        Validate(t, id, new CreateCategoryRequest { Name = c.Name, ParentCategoryId = parentId });
        c.ParentCategoryId = parentId; c.UpdatedAt = DateTime.UtcNow;
        await _uow.SaveChangesAsync(ct);
        return await GetByIdAsync(id, ct);
    }

    public async Task<bool> DeleteAsync(Guid id, CancellationToken ct = default)
    {
        var c = await _repo.GetByIdAsync(id, ct);
        if (c == null) return false;
        var t = await LoadAsync(ct);
        var children = t.Children[id].Count();
        if (children > 0) throw new InvalidOperationException($"“{c.Name}” has {children} subcategor{(children == 1 ? "y" : "ies")}. Move or delete them first.");
        var products = t.DirectCounts.GetValueOrDefault(id);
        if (products > 0) throw new InvalidOperationException($"“{c.Name}” still has {products} product{(products == 1 ? "" : "s")}. Move them to another category first.");
        _repo.Remove(c);
        await _uow.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>Checks name, parent, cycles and the depth limit. Returns the trimmed name.</summary>
    private static string Validate(Tree t, Guid? id, CreateCategoryRequest r)
    {
        var name = (r.Name ?? string.Empty).Trim();
        if (name.Length is 0 or > 100) throw new InvalidOperationException("Give the category a name of up to 100 characters.");
        var parent = r.ParentCategoryId;
        if (parent.HasValue)
        {
            if (!t.ById.ContainsKey(parent.Value)) throw new InvalidOperationException("The parent category doesn’t exist.");
            if (id.HasValue && (parent == id || t.Descendants(id.Value).Contains(parent.Value)))
                throw new InvalidOperationException("A category can’t be placed inside itself or one of its own subcategories.");
        }
        var parentDepth = parent.HasValue ? t.Depth(parent.Value) : 0;
        var height = id.HasValue && t.ById.ContainsKey(id.Value) ? t.Height(id.Value) : 1;
        if (parentDepth + height > CategoryRules.MaxDepth)
            throw new InvalidOperationException(height > 1
                ? $"Moving it there would make the tree {parentDepth + height} levels deep. Categories can go {CategoryRules.MaxDepth} levels deep."
                : $"Categories can go {CategoryRules.MaxDepth} levels deep, and that parent is already at level {parentDepth}.");
        if (t.Children[parent].Any(s => s.Id != id && string.Equals(s.Name, name, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException($"There’s already a “{name}” at this level.");
        return name;
    }

    private static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
}
