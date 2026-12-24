using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Services;

public sealed class ReportTotals { public int Orders { get; set; } public int Units { get; set; } public decimal Revenue { get; set; } public decimal Cost { get; set; } public decimal RevenueWithCost { get; set; } public int UnitsWithoutCost { get; set; } }
public sealed class ReportProduct { public Guid ProductId { get; set; } public string Name { get; set; } = ""; public int Units { get; set; } public decimal Revenue { get; set; } public decimal? Cost { get; set; } }
public sealed class ReportDay { public DateTime Day { get; set; } public decimal Revenue { get; set; } public decimal Profit { get; set; } }
public sealed class ReportCustomers { public int New { get; set; } public int Returning { get; set; } public decimal NewRevenue { get; set; } public decimal ReturningRevenue { get; set; } }
public sealed class ReportCoupon { public string Code { get; set; } = ""; public int Orders { get; set; } public int NewCustomers { get; set; } public decimal Discount { get; set; } public decimal Revenue { get; set; } }
public sealed record SalesReportDto(DateTime From, DateTime To, ReportTotals Totals, decimal OtherRefunds, IReadOnlyList<ReportDay> Days, IReadOnlyList<ReportProduct> Products, ReportCustomers Customers, IReadOnlyList<ReportCoupon> Coupons);

/// <summary>
/// What the store earned. Revenue is what customers paid for the goods: after discounts and returns, without tax and delivery.
/// Profit counts only items whose cost was known when they were sold, and the report says how many weren't.
/// </summary>
public sealed class ReportService(AppDbContext db)
{
    // Every counted order line with what is left of it after returns, and its share of the order's discount.
    private const string Lines = """
        WITH counted AS (
            SELECT o.*, CASE WHEN o."PosTransactionId" IS NOT NULL THEN COALESCE(o."LoyaltyMemberId"::text, lower(o."PosCustomerEmail")) ELSE COALESCE(lower(o."GuestEmail"), o."UserId") END AS customer
            FROM "Orders" o WHERE NOT o."IsDeleted" AND o."Status" NOT IN (5, 6) AND NOT (o."PaymentMethod" = {2} AND o."PaymentStatus" = 0)),
        back AS (
            SELECT id, SUM(n)::int AS n FROM (
                SELECT i."OrderItemId" AS id, i."Quantity" AS n FROM "ReturnItems" i JOIN "ReturnRequests" r ON r."Id" = i."ReturnRequestId" WHERE r."Status" = {3} AND NOT r."IsDeleted"
                UNION ALL SELECT i."OrderItemId", i."Quantity" FROM "PosRefundItems" i) x GROUP BY id),
        lines AS (
            SELECT o."Id" AS order_id, o."CreatedAt" AS at, o.customer, o."CouponCode" AS coupon, i."ProductId", i."Quantity" - COALESCE(b.n, 0) AS units, i."UnitCost" AS unit_cost,
                CASE WHEN i."Quantity" = 0 THEN 0 ELSE i."Total" * (i."Quantity" - COALESCE(b.n, 0)) / i."Quantity" * (CASE WHEN o."SubTotal" = 0 THEN 1 ELSE 1 - o."Discount" / o."SubTotal" END) END AS revenue
            FROM counted o JOIN "OrderItems" i ON i."OrderId" = o."Id" LEFT JOIN back b ON b.id = i."Id"
            WHERE o."CreatedAt" >= {0} AND o."CreatedAt" < {1})
        """;

    /// <param name="to">The day after the last one.</param>
    public async Task<SalesReportDto> GetAsync(DateTime from, DateTime to, CancellationToken ct)
    {
        if (to <= from || to - from > TimeSpan.FromDays(400)) throw new InvalidOperationException("Choose a period of at most 13 months.");
        IQueryable<T> Sql<T>(string rest) => db.Database.SqlQueryRaw<T>(Lines + rest, from, to, (int)Domain.Enums.PaymentMethod.Online, (int)Domain.Enums.ReturnStatus.Completed);
        var totals = (await Sql<ReportTotals>("""
            SELECT COUNT(DISTINCT order_id)::int AS "Orders", COALESCE(SUM(units), 0)::int AS "Units", ROUND(COALESCE(SUM(revenue), 0), 2) AS "Revenue", ROUND(COALESCE(SUM(units * unit_cost), 0), 2) AS "Cost",
                ROUND(COALESCE(SUM(revenue) FILTER (WHERE unit_cost IS NOT NULL), 0), 2) AS "RevenueWithCost", COALESCE(SUM(units) FILTER (WHERE unit_cost IS NULL), 0)::int AS "UnitsWithoutCost" FROM lines
            """).ToListAsync(ct))[0];
        var days = await Sql<ReportDay>("""
            SELECT date_trunc('day', at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS "Day", ROUND(SUM(revenue), 2) AS "Revenue", ROUND(COALESCE(SUM(revenue - units * unit_cost), 0), 2) AS "Profit" FROM lines GROUP BY 1 ORDER BY 1
            """).ToListAsync(ct);
        var products = await Sql<ReportProduct>("""
            SELECT l."ProductId", p."Name", SUM(units)::int AS "Units", ROUND(SUM(revenue), 2) AS "Revenue", CASE WHEN COUNT(*) FILTER (WHERE unit_cost IS NULL AND units > 0) = 0 THEN ROUND(SUM(units * unit_cost), 2) END AS "Cost"
            FROM lines l JOIN "Products" p ON p."Id" = l."ProductId" GROUP BY l."ProductId", p."Name" HAVING SUM(units) > 0 ORDER BY SUM(revenue) DESC LIMIT 50
            """).ToListAsync(ct);
        var customers = (await Sql<ReportCustomers>("""
            , firsts AS (SELECT customer, MIN("CreatedAt") AS first FROM counted WHERE customer IS NOT NULL GROUP BY customer),
            per AS (SELECT l.customer, SUM(revenue) AS revenue, COUNT(DISTINCT order_id) AS orders FROM lines l WHERE l.customer IS NOT NULL GROUP BY l.customer)
            SELECT COUNT(*) FILTER (WHERE f.first >= {0})::int AS "New", COUNT(*) FILTER (WHERE f.first < {0})::int AS "Returning",
                ROUND(COALESCE(SUM(per.revenue) FILTER (WHERE f.first >= {0}), 0), 2) AS "NewRevenue", ROUND(COALESCE(SUM(per.revenue) FILTER (WHERE f.first < {0}), 0), 2) AS "ReturningRevenue"
            FROM per JOIN firsts f USING (customer)
            """).ToListAsync(ct))[0];
        var coupons = await Sql<ReportCoupon>("""
            , firsts AS (SELECT customer, MIN("CreatedAt") AS first FROM counted WHERE customer IS NOT NULL GROUP BY customer)
            SELECT o."CouponCode" AS "Code", COUNT(*)::int AS "Orders", COUNT(*) FILTER (WHERE f.first = o."CreatedAt")::int AS "NewCustomers", ROUND(SUM(o."Discount"), 2) AS "Discount",
                ROUND(COALESCE(SUM((SELECT SUM(revenue) FROM lines l WHERE l.order_id = o."Id")), 0), 2) AS "Revenue"
            FROM counted o LEFT JOIN firsts f ON f.customer = o.customer WHERE o."CouponCode" IS NOT NULL AND o."CreatedAt" >= {0} AND o."CreatedAt" < {1} GROUP BY o."CouponCode" ORDER BY 2 DESC LIMIT 100
            """).ToListAsync(ct);
        // Money returned by hand, without items coming back, isn't in the lines above.
        var other = await db.OnlineRefunds.Where(r => r.Status == Domain.Enums.OnlineRefundStatus.Done && r.CompletedAt >= from && r.CompletedAt < to
            && r.Payment.Order.Status != Domain.Enums.OrderStatus.Refunded && r.Payment.Order.Status != Domain.Enums.OrderStatus.Cancelled && !r.Payment.Order.Returns.Any(x => x.Status == Domain.Enums.ReturnStatus.Completed)).SumAsync(r => (decimal?)r.Amount, ct) ?? 0;
        return new(from, to, totals, other, days, products, customers, coupons);
    }
}
