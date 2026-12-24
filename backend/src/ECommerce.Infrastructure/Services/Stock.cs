using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

/// <summary>
/// The only way stock changes. Keeps a product's stock equal to the sum of its options and writes the history.
/// Call it inside a transaction, products in id order (so two orders never wait for each other), and save afterwards.
/// </summary>
public static class Stock
{
    public sealed record Why(StockReason Reason, string? Reference = null, string? UserId = null, string? Note = null);

    /// <summary>Takes stock only if there is enough. False changes nothing.</summary>
    public static async Task<bool> TryTakeAsync(AppDbContext db, Guid productId, Guid? variantId, int quantity, Why why, CancellationToken ct)
    {
        if (quantity <= 0) return quantity == 0;
        await LockAsync(db, productId, ct);
        if (variantId is { } v)
        {
            if (await db.ProductVariants.Where(x => x.Id == v && x.ProductId == productId && !x.IsDeleted && x.StockQuantity >= quantity)
                    .ExecuteUpdateAsync(s => s.SetProperty(x => x.StockQuantity, x => x.StockQuantity - quantity), ct) != 1) return false;
            await db.Products.Where(p => p.Id == productId).ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, p => p.StockQuantity - quantity), ct);
        }
        else if (await db.Products.Where(p => p.Id == productId && p.StockQuantity >= quantity && !p.Variants.Any(x => !x.IsDeleted))
                     .ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, p => p.StockQuantity - quantity), ct) != 1) return false;
        await RecordAsync(db, productId, variantId, -quantity, why, ct);
        return true;
    }

    /// <summary>Puts items back. Items of an option that no longer exists are written off, because nobody could buy them.</summary>
    public static async Task AddAsync(AppDbContext db, Guid productId, Guid? variantId, int quantity, Why why, CancellationToken ct)
    {
        if (quantity <= 0) return;
        await LockAsync(db, productId, ct);
        if (variantId is { } v)
        {
            if (await db.ProductVariants.Where(x => x.Id == v && x.ProductId == productId && !x.IsDeleted).ExecuteUpdateAsync(s => s.SetProperty(x => x.StockQuantity, x => x.StockQuantity + quantity), ct) != 1) return;
            await db.Products.Where(p => p.Id == productId).ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, p => p.StockQuantity + quantity), ct);
        }
        // Sold before the product had options: there is no way to know which option it is now.
        else if (await db.Products.Where(p => p.Id == productId && !p.Variants.Any(x => !x.IsDeleted)).ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, p => p.StockQuantity + quantity), ct) != 1) return;
        await RecordAsync(db, productId, variantId, quantity, why, ct);
    }

    /// <summary>Adds or removes a known difference, never going below zero.</summary>
    public static async Task ChangeAsync(AppDbContext db, Guid productId, Guid? variantId, int change, Why why, CancellationToken ct)
    {
        if (change > 0) await AddAsync(db, productId, variantId, change, why, ct);
        else if (change < 0 && !await TryTakeAsync(db, productId, variantId, -change, why, ct)) throw new InvalidOperationException("There is less in stock than you want to remove. Refresh to see the current number.");
    }

    /// <summary>The product always comes first, also for its options, or two orders could each hold what the other needs.</summary>
    private static Task LockAsync(AppDbContext db, Guid productId, CancellationToken ct) => db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Products\" WHERE \"Id\" = {productId} FOR NO KEY UPDATE", ct);

    private static async Task RecordAsync(AppDbContext db, Guid productId, Guid? variantId, int change, Why why, CancellationToken ct)
    {
        // This transaction holds the row, so nobody else can have changed it in between.
        var balance = variantId is { } v
            ? await db.ProductVariants.Where(x => x.Id == v).Select(x => x.StockQuantity).FirstAsync(ct)
            : await db.Products.Where(p => p.Id == productId).Select(p => p.StockQuantity).FirstAsync(ct);
        db.StockMovements.Add(new StockMovement { ProductId = productId, VariantId = variantId, Change = change, Balance = balance, Reason = why.Reason, Reference = why.Reference, UserId = why.UserId ?? db.ActorId, Note = why.Note });
    }
}
