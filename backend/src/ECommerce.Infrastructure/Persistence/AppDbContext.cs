using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Persistence;

public class AppDbContext : IdentityDbContext<ApplicationUser>
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Brand> Brands => Set<Brand>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<ProductImage> ProductImages => Set<ProductImage>();
    public DbSet<Cart> Carts => Set<Cart>();
    public DbSet<CartItem> CartItems => Set<CartItem>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<Address> Addresses => Set<Address>();
    public DbSet<Review> Reviews => Set<Review>();
    public DbSet<Wishlist> Wishlists => Set<Wishlist>();
    public DbSet<WishlistItem> WishlistItems => Set<WishlistItem>();
    public DbSet<Coupon> Coupons => Set<Coupon>();
    public DbSet<NewsletterSubscriber> NewsletterSubscribers => Set<NewsletterSubscriber>();
    public DbSet<LoyaltyMember> LoyaltyMembers => Set<LoyaltyMember>();
    public DbSet<RegisterShift> RegisterShifts => Set<RegisterShift>();
    public DbSet<CashMovement> CashMovements => Set<CashMovement>();
    public DbSet<PosPayment> PosPayments => Set<PosPayment>();
    public DbSet<PosRefund> PosRefunds => Set<PosRefund>();
    public DbSet<PosRefundItem> PosRefundItems => Set<PosRefundItem>();
    public DbSet<ProductView> ProductViews => Set<ProductView>();
    public DbSet<ProductCartAdd> ProductCartAdds => Set<ProductCartAdd>();
    public DbSet<ProductOldSlug> ProductOldSlugs => Set<ProductOldSlug>();
    public DbSet<StoreSettings> StoreSettings => Set<StoreSettings>();
    public DbSet<DeliveryPartner> DeliveryPartners => Set<DeliveryPartner>();
    public DbSet<ReturnRequest> ReturnRequests => Set<ReturnRequest>();
    public DbSet<ReturnItem> ReturnItems => Set<ReturnItem>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.Entity<NewsletterSubscriber>(e =>
        {
            e.Property(s => s.Email).HasMaxLength(256);
            e.Property(s => s.NormalizedEmail).HasMaxLength(256);
            e.Property(s => s.UnsubscribeToken).HasMaxLength(64);
            e.Property(s => s.Source).HasMaxLength(40);
            e.HasIndex(s => s.NormalizedEmail).IsUnique();
            e.HasIndex(s => s.UnsubscribeToken).IsUnique();
        });
        builder.Entity<StoreSettings>(e =>
        {
            e.Property(s => s.Id).ValueGeneratedNever();
            e.Property(s => s.StoreName).HasMaxLength(80);
            e.Property(s => s.Currency).HasMaxLength(3);
            e.Property(s => s.Language).HasMaxLength(10);
            e.Property(s => s.TaxLabel).HasMaxLength(24);
            e.Property(s => s.ReceiptFooter).HasMaxLength(240);
            e.HasData(new StoreSettings { Id = 1, UpdatedAt = new DateTime(2026, 12, 11, 0, 0, 0, DateTimeKind.Utc) });
        });
        builder.Entity<LoyaltyMember>(e =>
        {
            e.Property(m => m.Name).HasMaxLength(160);
            e.Property(m => m.Email).HasMaxLength(256);
            e.Property(m => m.NormalizedEmail).HasMaxLength(256);
            e.Property(m => m.Phone).HasMaxLength(40);
            e.Property(m => m.NormalizedPhone).HasMaxLength(40);
            e.HasIndex(m => m.NormalizedEmail).IsUnique().HasFilter("\"NormalizedEmail\" IS NOT NULL");
            e.HasIndex(m => m.NormalizedPhone).IsUnique().HasFilter("\"NormalizedPhone\" IS NOT NULL");
        });
        builder.Entity<Product>().Property(p => p.Slug).HasMaxLength(120);
        builder.Entity<Product>().HasIndex(p => p.Slug).IsUnique();
        builder.Entity<ProductOldSlug>(e =>
        {
            e.HasKey(s => s.Slug);
            e.Property(s => s.Slug).HasMaxLength(120);
            e.HasOne(s => s.Product).WithMany().HasForeignKey(s => s.ProductId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<Product>()
            .HasOne(p => p.Category).WithMany(c => c.Products).HasForeignKey(p => p.CategoryId).OnDelete(DeleteBehavior.Restrict);
        builder.Entity<Product>()
            .HasOne(p => p.Brand).WithMany(b => b.Products).HasForeignKey(p => p.BrandId).OnDelete(DeleteBehavior.SetNull);
        builder.Entity<ProductImage>()
            .HasOne(i => i.Product).WithMany(p => p.Images).HasForeignKey(i => i.ProductId).OnDelete(DeleteBehavior.Cascade);
        builder.Entity<CartItem>()
            .HasOne(i => i.Cart).WithMany(c => c.Items).HasForeignKey(i => i.CartId).OnDelete(DeleteBehavior.Cascade);
        builder.Entity<CartItem>()
            .HasOne(i => i.Product).WithMany(p => p.CartItems).HasForeignKey(i => i.ProductId).OnDelete(DeleteBehavior.Restrict);
        builder.Entity<OrderItem>()
            .HasOne(i => i.Order).WithMany(o => o.Items).HasForeignKey(i => i.OrderId).OnDelete(DeleteBehavior.Cascade);
        builder.Entity<OrderItem>()
            .HasOne(i => i.Product).WithMany(p => p.OrderItems).HasForeignKey(i => i.ProductId).OnDelete(DeleteBehavior.Restrict);
        builder.Entity<Order>()
            .HasOne(o => o.ShippingAddress).WithMany().HasForeignKey(o => o.ShippingAddressId).OnDelete(DeleteBehavior.SetNull);
        builder.Entity<Order>().HasIndex(o => o.PosTransactionId).IsUnique().HasFilter("\"PosTransactionId\" IS NOT NULL");
        builder.Entity<Order>().HasOne<LoyaltyMember>().WithMany().HasForeignKey(o => o.LoyaltyMemberId).OnDelete(DeleteBehavior.SetNull);
        builder.Entity<Order>().Property(o => o.PosReviewNote).HasMaxLength(4000);
        builder.Entity<Order>().HasOne<RegisterShift>().WithMany().HasForeignKey(o => o.ShiftId).OnDelete(DeleteBehavior.Restrict);
        builder.Entity<Product>().Property(p => p.Barcode).HasMaxLength(64);
        builder.Entity<Product>().HasIndex(p => p.Barcode).IsUnique().HasFilter("\"Barcode\" IS NOT NULL");
        builder.Entity<RegisterShift>(e =>
        {
            e.Property(s => s.RegisterName).HasMaxLength(60);
            e.Property(s => s.OpenedByUserId).HasMaxLength(450);
            e.Property(s => s.ClosedByUserId).HasMaxLength(450);
            e.Property(s => s.ClosingNote).HasMaxLength(500);
            e.HasIndex(s => s.OpenedAt);
            // A register has one drawer, so it can have only one open shift.
            e.HasIndex(s => s.RegisterName).IsUnique().HasFilter("\"ClosedAt\" IS NULL");
        });
        builder.Entity<CashMovement>(e =>
        {
            e.Property(m => m.Reason).HasMaxLength(200);
            e.Property(m => m.UserId).HasMaxLength(450);
            e.HasOne(m => m.Shift).WithMany(s => s.Movements).HasForeignKey(m => m.ShiftId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<PosPayment>(e =>
        {
            e.Property(p => p.Reference).HasMaxLength(40);
            e.HasOne(p => p.Order).WithMany(o => o.PosPayments).HasForeignKey(p => p.OrderId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<PosRefund>(e =>
        {
            e.Property(r => r.TransactionId).HasMaxLength(32);
            e.Property(r => r.Reason).HasMaxLength(300);
            e.Property(r => r.UserId).HasMaxLength(450);
            e.HasIndex(r => r.TransactionId).IsUnique();
            e.HasOne(r => r.Order).WithMany(o => o.PosRefunds).HasForeignKey(r => r.OrderId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(r => r.Shift).WithMany().HasForeignKey(r => r.ShiftId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<PosRefundItem>(e =>
        {
            e.HasOne(i => i.Refund).WithMany(r => r.Items).HasForeignKey(i => i.RefundId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(i => i.OrderItem).WithMany().HasForeignKey(i => i.OrderItemId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<ProductView>(e =>
        {
            e.HasIndex(v => new { v.ProductId, v.VisitorId });
            e.HasIndex(v => v.StartedAt);
            e.HasIndex(v => v.LiveUntil);
            e.HasOne(v => v.Product).WithMany().HasForeignKey(v => v.ProductId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<ProductCartAdd>(e =>
        {
            e.HasIndex(a => a.CreatedAt);
            e.HasOne(a => a.Product).WithMany().HasForeignKey(a => a.ProductId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<DeliveryPartner>(e =>
        {
            e.Property(p => p.Name).HasMaxLength(120);
            e.Property(p => p.Phone).HasMaxLength(40);
            e.Property(p => p.Email).HasMaxLength(256);
            e.Property(p => p.TrackingUrlTemplate).HasMaxLength(300);
            e.Property(p => p.Notes).HasMaxLength(500);
        });
        builder.Entity<Order>(e =>
        {
            e.Property(o => o.DeliveryManName).HasMaxLength(120);
            e.Property(o => o.DeliveryManPhone).HasMaxLength(40);
            e.Property(o => o.TrackingNumber).HasMaxLength(80);
            e.Property(o => o.DeliveredTo).HasMaxLength(120);
            e.HasOne(o => o.DeliveryPartner).WithMany().HasForeignKey(o => o.DeliveryPartnerId).OnDelete(DeleteBehavior.SetNull);
        });
        builder.Entity<ReturnRequest>(e =>
        {
            e.Property(r => r.Reason).HasMaxLength(1000);
            e.Property(r => r.AdminNote).HasMaxLength(1000);
            e.Property(r => r.PickupManName).HasMaxLength(120);
            e.Property(r => r.PickupManPhone).HasMaxLength(40);
            e.HasOne(r => r.Order).WithMany(o => o.Returns).HasForeignKey(r => r.OrderId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(r => r.PickupPartner).WithMany().HasForeignKey(r => r.PickupPartnerId).OnDelete(DeleteBehavior.SetNull);
        });
        builder.Entity<ReturnItem>(e =>
        {
            e.Property(i => i.ProductName).HasMaxLength(500);
            e.HasOne(i => i.ReturnRequest).WithMany(r => r.Items).HasForeignKey(i => i.ReturnRequestId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(i => i.OrderItem).WithMany().HasForeignKey(i => i.OrderItemId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<Review>()
            .HasOne(r => r.Product).WithMany(p => p.Reviews).HasForeignKey(r => r.ProductId).OnDelete(DeleteBehavior.Cascade);
        builder.Entity<WishlistItem>()
            .HasOne(w => w.Wishlist).WithMany(wl => wl.Items).HasForeignKey(w => w.WishlistId).OnDelete(DeleteBehavior.Cascade);
        builder.Entity<WishlistItem>()
            .HasOne(w => w.Product).WithMany(p => p.WishlistItems).HasForeignKey(w => w.ProductId).OnDelete(DeleteBehavior.Restrict);
        builder.Entity<Category>()
            .HasOne(c => c.ParentCategory).WithMany(c => c.SubCategories).HasForeignKey(c => c.ParentCategoryId).OnDelete(DeleteBehavior.Restrict);

        // decimal precision
        foreach (var entityType in builder.Model.GetEntityTypes())
        {
            foreach (var prop in entityType.GetProperties())
            {
                if (prop.ClrType == typeof(decimal) || prop.ClrType == typeof(decimal?))
                {
                    prop.SetPrecision(18);
                    prop.SetScale(2);
                }
            }
        }
        // A tax rate is a fraction (e.g. 0.0725), so it needs more than two decimal places.
        builder.Entity<StoreSettings>().Property(s => s.TaxRate).HasPrecision(6, 4);
    }
}
