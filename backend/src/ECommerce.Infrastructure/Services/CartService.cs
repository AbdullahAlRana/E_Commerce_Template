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
            cart = new Cart { UserId = userId };
            await _carts.AddAsync(cart, ct);
            await _uow.SaveChangesAsync(ct);
            cart = await _carts.GetByUserIdAsync(userId, ct) ?? cart;
        }
        return cart;
    }

    private static CartDto Map(Cart cart) => new()
    {
        Id = cart.Id,
        Items = cart.Items.Select(i => new CartItemDto
        {
            Id = i.Id,
            ProductId = i.ProductId,
            ProductName = i.Product.Name,
            ProductSlug = i.Product.Slug,
            ProductImage = i.Product.Images.FirstOrDefault(x => x.IsPrimary)?.Url ?? i.Product.Images.FirstOrDefault()?.Url,
            UnitPrice = i.Product.DiscountPrice ?? i.Product.Price, // current price; checkout charges this
            Quantity = i.Quantity,
            StockQuantity = i.Product.StockQuantity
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
        var product = await _products.GetByIdAsync(request.ProductId, ct);
        if (product == null || !product.IsActive) throw new InvalidOperationException("Product not found.");
        if (request.Quantity is < 1 or > 99) throw new InvalidOperationException("Choose a valid quantity.");
        var existing = cart.Items.FirstOrDefault(i => i.ProductId == request.ProductId);
        if ((existing?.Quantity ?? 0) + request.Quantity > 99) throw new InvalidOperationException("Choose a valid quantity.");
        if (product.StockQuantity < request.Quantity + (existing?.Quantity ?? 0)) throw new InvalidOperationException("Insufficient stock.");
        if (existing != null)
        {
            existing.Quantity += request.Quantity;
            existing.UnitPrice = product.DiscountPrice ?? product.Price;
        }
        else
        {
            var item = new CartItem { CartId = cart.Id, ProductId = product.Id, Quantity = request.Quantity, UnitPrice = product.DiscountPrice ?? product.Price };
            cart.Items.Add(item);
            _db.Entry(item).State = EntityState.Added;
        }
        await _uow.SaveChangesAsync(ct);
        cart = await _carts.GetByUserIdAsync(userId, ct) ?? cart;
        return Map(cart);
    }

    public async Task<CartDto> MergeGuestItemsAsync(string userId, MergeCartRequest request, CancellationToken ct = default)
    {
        if (request.Items is null || request.Items.Count > 30 || request.Items.Any(item => item.ProductId == Guid.Empty || item.Quantity is < 1 or > 99))
            throw new InvalidOperationException("The guest cart contains invalid items.");

        var requested = request.Items
            .GroupBy(item => item.ProductId)
            .Select(group => new { ProductId = group.Key, Quantity = Math.Min(group.Sum(item => item.Quantity), 99) })
            .ToList();
        var cart = await GetOrCreateCartAsync(userId, ct);
        var productIds = requested.Select(item => item.ProductId).ToArray();
        var products = await _db.Products
            .Include(product => product.Images)
            .Where(product => product.IsActive && !product.IsDeleted && productIds.Contains(product.Id))
            .ToDictionaryAsync(product => product.Id, ct);

        foreach (var requestedItem in requested)
        {
            if (!products.TryGetValue(requestedItem.ProductId, out var product)) continue;
            var existing = cart.Items.FirstOrDefault(item => item.ProductId == product.Id);
            var available = Math.Max(0, product.StockQuantity - (existing?.Quantity ?? 0));
            var quantity = Math.Min(requestedItem.Quantity, available);
            if (quantity == 0) continue;
            if (existing != null)
            {
                existing.Quantity += quantity;
                existing.UnitPrice = product.DiscountPrice ?? product.Price;
            }
            else
            {
                var item = new CartItem { CartId = cart.Id, ProductId = product.Id, Quantity = quantity, UnitPrice = product.DiscountPrice ?? product.Price };
                cart.Items.Add(item);
                _db.Entry(item).State = EntityState.Added;
            }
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
            if (request.Quantity > item.Product.StockQuantity) throw new InvalidOperationException($"Only {item.Product.StockQuantity} left in stock.");
            item.Quantity = request.Quantity;
        }
        await _uow.SaveChangesAsync(ct);
        cart = await _carts.GetByUserIdAsync(userId, ct) ?? cart;
        return Map(cart);
    }

    public async Task<CartDto> RemoveItemAsync(string userId, Guid itemId, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        var item = cart.Items.FirstOrDefault(i => i.Id == itemId);
        if (item != null) cart.Items.Remove(item);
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
