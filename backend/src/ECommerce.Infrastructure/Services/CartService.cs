using ECommerce.Application.Abstractions.Repositories;
using ECommerce.Application.DTOs.Cart;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public class CartService : ICartService
{
    private readonly ICartRepository _carts;
    private readonly IProductRepository _products;
    private readonly IUnitOfWork _uow;
    private readonly AppDbContext _db;

    public CartService(ICartRepository carts, IProductRepository products, IUnitOfWork uow, AppDbContext db)
    { _carts = carts; _products = products; _uow = uow; _db = db; }

    private async Task<Cart> GetOrCreateCartAsync(string userId, CancellationToken ct)
    {
        var cart = await _carts.GetByUserIdAsync(userId, ct);
        if (cart == null)
        {
            // Two first visits at once make one bag, not two.
            await _db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO \"Carts\" (\"Id\", \"UserId\", \"CreatedAt\", \"IsDeleted\") VALUES ({Guid.NewGuid()}, {userId}, {DateTime.UtcNow}, false) ON CONFLICT DO NOTHING", ct);
            cart = await _carts.GetByUserIdAsync(userId, ct) ?? throw new InvalidOperationException("Your bag could not be opened. Please try again.");
        }
        return cart;
    }

    private static decimal PriceOf(Product p, ProductVariant? v) => (p.DiscountPrice ?? p.Price) + (v?.PriceExtra ?? 0);
    /// <summary>What can be bought: nothing of a removed option, and nothing of a product that got options after it went into the bag.</summary>
    private static int StockOf(Product p, ProductVariant? v) => v != null ? (v.IsDeleted ? 0 : v.StockQuantity) : p.Variants.Any(x => !x.IsDeleted) ? 0 : p.StockQuantity;

    private static CartDto Map(Cart cart) => new()
    {
        Id = cart.Id,
        Items = cart.Items.Select(i => new CartItemDto
        {
            Id = i.Id,
            ProductId = i.ProductId,
            ProductName = i.Product.Name,
            ProductSlug = i.Product.Slug,
            VariantId = i.VariantId,
            VariantName = i.Variant?.Name,
            ProductImage = i.Variant?.ImageUrl ?? i.Product.Images.FirstOrDefault(x => x.IsPrimary)?.Url ?? i.Product.Images.FirstOrDefault()?.Url,
            UnitPrice = PriceOf(i.Product, i.Variant), // current price; checkout charges this
            Quantity = i.Quantity,
            StockQuantity = StockOf(i.Product, i.Variant)
        }).ToList()
    };

    public async Task<CartDto> GetCartAsync(string userId, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        return Map(cart);
    }

    public async Task<CartDto> AddItemAsync(string userId, AddToCartRequest request, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        var product = await _db.Products.Include(p => p.Variants).FirstOrDefaultAsync(p => p.Id == request.ProductId && !p.IsDeleted, ct);
        if (product == null || !product.IsActive) throw new InvalidOperationException("Product not found.");
        if (request.Quantity is < 1 or > 99) throw new InvalidOperationException("Choose a valid quantity.");
        var variant = request.VariantId is { } vid ? product.Variants.FirstOrDefault(v => v.Id == vid && !v.IsDeleted) ?? throw new InvalidOperationException("That option is no longer available.") : null;
        if (variant == null && product.Variants.Any(v => !v.IsDeleted)) throw new InvalidOperationException($"Choose {(product.Option2Name == null ? $"a {product.Option1Name?.ToLowerInvariant()}" : "your options")} first.");
        var existing = cart.Items.FirstOrDefault(i => i.ProductId == request.ProductId && i.VariantId == request.VariantId);
        if ((existing?.Quantity ?? 0) + request.Quantity > 99) throw new InvalidOperationException("Choose a valid quantity.");
        if (StockOf(product, variant) < request.Quantity + (existing?.Quantity ?? 0)) throw new InvalidOperationException("Insufficient stock.");
        if (existing != null)
        {
            existing.Quantity += request.Quantity;
            existing.UnitPrice = PriceOf(product, variant);
        }
        else
        {
            var item = new CartItem { CartId = cart.Id, ProductId = product.Id, VariantId = variant?.Id, Quantity = request.Quantity, UnitPrice = PriceOf(product, variant) };
            cart.Items.Add(item);
            _db.Entry(item).State = EntityState.Added;
        }
        cart.ChangedAt = DateTime.UtcNow;
        await _uow.SaveChangesAsync(ct);
        cart = await _carts.GetByUserIdAsync(userId, ct) ?? cart;
        return Map(cart);
    }

    public async Task<CartDto> MergeGuestItemsAsync(string userId, MergeCartRequest request, CancellationToken ct = default)
    {
        if (request.Items is null || request.Items.Count > 30 || request.Items.Any(item => item.ProductId == Guid.Empty || item.Quantity is < 1 or > 99))
            throw new InvalidOperationException("The guest cart contains invalid items.");

        var requested = request.Items
            .GroupBy(item => (item.ProductId, item.VariantId))
            .Select(group => new { group.Key.ProductId, group.Key.VariantId, Quantity = Math.Min(group.Sum(item => item.Quantity), 99) })
            .ToList();
        var cart = await GetOrCreateCartAsync(userId, ct);
        var productIds = requested.Select(item => item.ProductId).ToArray();
        var products = await _db.Products
            .Include(product => product.Images).Include(product => product.Variants)
            .Where(product => product.IsActive && !product.IsDeleted && productIds.Contains(product.Id))
            .ToDictionaryAsync(product => product.Id, ct);

        foreach (var requestedItem in requested)
        {
            if (!products.TryGetValue(requestedItem.ProductId, out var product)) continue;
            var variant = product.Variants.FirstOrDefault(v => v.Id == requestedItem.VariantId && !v.IsDeleted);
            if (requestedItem.VariantId != null && variant == null) continue;
            var existing = cart.Items.FirstOrDefault(item => item.ProductId == product.Id && item.VariantId == requestedItem.VariantId);
            var available = Math.Max(0, StockOf(product, variant) - (existing?.Quantity ?? 0));
            var quantity = Math.Min(requestedItem.Quantity, available);
            if (quantity == 0) continue;
            if (existing != null)
            {
                existing.Quantity += quantity;
                existing.UnitPrice = PriceOf(product, variant);
            }
            else
            {
                var item = new CartItem { CartId = cart.Id, ProductId = product.Id, VariantId = variant?.Id, Quantity = quantity, UnitPrice = PriceOf(product, variant) };
                cart.Items.Add(item);
                _db.Entry(item).State = EntityState.Added;
            }
            cart.ChangedAt = DateTime.UtcNow;
        }

        await _uow.SaveChangesAsync(ct);
        cart = await _carts.GetByUserIdAsync(userId, ct) ?? cart;
        return Map(cart);
    }

    public async Task<CartDto> UpdateItemAsync(string userId, Guid itemId, UpdateCartItemRequest request, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        var item = cart.Items.FirstOrDefault(i => i.Id == itemId);
        if (item == null) throw new InvalidOperationException("Item not found.");
        if (request.Quantity <= 0)
        {
            cart.Items.Remove(item);
        }
        else
        {
            if (request.Quantity > 99) throw new InvalidOperationException("Choose a valid quantity.");
            var left = StockOf(item.Product, item.Variant);
            if (request.Quantity > left) throw new InvalidOperationException(left == 0 ? "This is out of stock." : $"Only {left} left in stock.");
            item.Quantity = request.Quantity;
        }
        cart.ChangedAt = DateTime.UtcNow;
        await _uow.SaveChangesAsync(ct);
        cart = await _carts.GetByUserIdAsync(userId, ct) ?? cart;
        return Map(cart);
    }

    public async Task<CartDto> RemoveItemAsync(string userId, Guid itemId, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        var item = cart.Items.FirstOrDefault(i => i.Id == itemId);
        if (item != null) { cart.Items.Remove(item); cart.ChangedAt = DateTime.UtcNow; }
        await _uow.SaveChangesAsync(ct);
        cart = await _carts.GetByUserIdAsync(userId, ct) ?? cart;
        return Map(cart);
    }

    public async Task ClearAsync(string userId, CancellationToken ct = default)
    {
        var cart = await _carts.GetByUserIdAsync(userId, ct);
        if (cart != null)
        {
            cart.Items.Clear();
            await _uow.SaveChangesAsync(ct);
        }
    }
}
