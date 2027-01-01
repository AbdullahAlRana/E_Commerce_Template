using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Infrastructure.Persistence;

public class AppDbContext : IdentityDbContext<ApplicationUser>, Microsoft.AspNetCore.DataProtection.EntityFrameworkCore.IDataProtectionKeyContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    /// <summary>Who is making this request, for the stock history. Empty for the store's own background work.</summary>
    public string? ActorId { get; set; }

    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Brand> Brands => Set<Brand>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<ProductImage> ProductImages => Set<ProductImage>();
    public DbSet<ProductVariant> ProductVariants => Set<ProductVariant>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();
    public DbSet<Supplier> Suppliers => Set<Supplier>();
    public DbSet<PurchaseOrder> PurchaseOrders => Set<PurchaseOrder>();
    public DbSet<PurchaseOrderItem> PurchaseOrderItems => Set<PurchaseOrderItem>();
    public DbSet<DeliveryZone> DeliveryZones => Set<DeliveryZone>();
    public DbSet<NewsletterCampaign> NewsletterCampaigns => Set<NewsletterCampaign>();
    public DbSet<NewsletterDelivery> NewsletterDeliveries => Set<NewsletterDelivery>();
    public DbSet<AuditEntry> AuditEntries => Set<AuditEntry>();
    public DbSet<ErrorReport> ErrorReports => Set<ErrorReport>();
    /// <summary>Keys that protect email links. In the database, so they survive a redeploy and are shared by every server.</summary>
    public DbSet<Microsoft.AspNetCore.DataProtection.EntityFrameworkCore.DataProtectionKey> DataProtectionKeys => Set<Microsoft.AspNetCore.DataProtection.EntityFrameworkCore.DataProtectionKey>();
    public DbSet<Cart> Carts => Set<Cart>();
    public DbSet<UserSession> UserSessions => Set<UserSession>();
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
    public DbSet<StockAlert> StockAlerts => Set<StockAlert>();
    public DbSet<ProductQuestion> ProductQuestions => Set<ProductQuestion>();
    public DbSet<UserNotification> UserNotifications => Set<UserNotification>();
    public DbSet<ChatConversation> ChatConversations => Set<ChatConversation>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();
    public DbSet<OnlinePayment> OnlinePayments => Set<OnlinePayment>();
    public DbSet<OnlineRefund> OnlineRefunds => Set<OnlineRefund>();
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
            e.Property(s => s.LegalName).HasMaxLength(120);
            e.Property(s => s.SupportEmail).HasMaxLength(256);
            e.Property(s => s.SupportPhone).HasMaxLength(40);
            e.Property(s => s.SupportHours).HasMaxLength(80);
            e.Property(s => s.Address).HasMaxLength(300);
            e.Property(s => s.Instagram).HasMaxLength(300);
            e.Property(s => s.Facebook).HasMaxLength(300);
            e.Property(s => s.Pinterest).HasMaxLength(300);
            e.Property(s => s.TikTok).HasMaxLength(300);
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
        builder.Entity<UserNotification>(e =>
        {
            e.Property(n => n.UserId).HasMaxLength(450);
            e.Property(n => n.Key).HasMaxLength(100);
            e.Property(n => n.Kind).HasMaxLength(20);
            e.Property(n => n.Title).HasMaxLength(200);
            e.Property(n => n.Body).HasMaxLength(500);
            e.Property(n => n.Link).HasMaxLength(300);
            e.HasIndex(n => new { n.UserId, n.Key }).IsUnique();
            e.HasIndex(n => new { n.UserId, n.CreatedAt });
        });
        builder.Entity<ChatConversation>(e =>
        {
            e.Property(c => c.UserId).HasMaxLength(450);
            e.Property(c => c.GuestKeyHash).HasMaxLength(64);
            e.Property(c => c.CustomerName).HasMaxLength(200);
            e.Property(c => c.CustomerEmail).HasMaxLength(256);
            e.Property(c => c.AssignedToUserId).HasMaxLength(450);
            e.Property(c => c.AssignedToName).HasMaxLength(200);
            e.Property(c => c.LastMessagePreview).HasMaxLength(120);
            // One conversation per customer. PostgreSQL allows any number of empty values here.
            e.HasIndex(c => c.UserId).IsUnique();
            e.HasIndex(c => c.GuestKeyHash).IsUnique();
            e.HasIndex(c => new { c.IsClosed, c.LastMessageAt });
        });
        builder.Entity<ChatMessage>(e =>
        {
            e.Property(m => m.SenderUserId).HasMaxLength(450);
            e.Property(m => m.SenderName).HasMaxLength(200);
            e.Property(m => m.Text).HasMaxLength(2000);
            e.Property(m => m.TopicKind).HasMaxLength(20);
            e.Property(m => m.TopicLabel).HasMaxLength(300);
            e.Property(m => m.TopicRef).HasMaxLength(300);
            e.HasIndex(m => new { m.ConversationId, m.ClientId }).IsUnique();
            e.HasIndex(m => new { m.ConversationId, m.CreatedAt });
            e.HasOne(m => m.Conversation).WithMany(c => c.Messages).HasForeignKey(m => m.ConversationId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<StockAlert>(e =>
        {
            e.Property(a => a.Email).HasMaxLength(256);
            e.Property(a => a.NormalizedEmail).HasMaxLength(256);
            e.Property(a => a.UserId).HasMaxLength(450);
            // One open request per person and product or option.
            e.HasOne(a => a.Variant).WithMany().HasForeignKey(a => a.VariantId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(a => new { a.ProductId, a.VariantId, a.NormalizedEmail }).IsUnique().AreNullsDistinct(false).HasFilter("\"NotifiedAt\" IS NULL");
            e.HasOne(a => a.Product).WithMany().HasForeignKey(a => a.ProductId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<ProductQuestion>(e =>
        {
            e.Property(q => q.UserId).HasMaxLength(450);
            e.Property(q => q.UserName).HasMaxLength(160);
            e.Property(q => q.Text).HasMaxLength(600);
            e.Property(q => q.Answer).HasMaxLength(2000);
            e.Property(q => q.AnsweredByUserId).HasMaxLength(450);
            e.HasIndex(q => q.UserId);
            e.HasOne(q => q.Product).WithMany().HasForeignKey(q => q.ProductId).OnDelete(DeleteBehavior.Cascade);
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
        builder.Entity<OnlinePayment>(e =>
        {
            e.Property(p => p.Provider).HasMaxLength(20);
            e.Property(p => p.TransactionId).HasMaxLength(30);
            e.Property(p => p.Currency).HasMaxLength(3);
            e.Property(p => p.Method).HasMaxLength(100);
            e.Property(p => p.BankTransactionId).HasMaxLength(100);
            e.Property(p => p.Attention).HasMaxLength(500);
            e.HasIndex(p => p.TransactionId).IsUnique();
            e.HasIndex(p => new { p.Status, p.CreatedAt });
            // A record of money received must outlive everything around it.
            e.HasOne(p => p.Order).WithMany(o => o.OnlinePayments).HasForeignKey(p => p.OrderId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<OnlineRefund>(e =>
        {
            e.Property(r => r.Reason).HasMaxLength(200);
            e.Property(r => r.GatewayReference).HasMaxLength(100);
            e.Property(r => r.Error).HasMaxLength(500);
            e.Property(r => r.RequestedByUserId).HasMaxLength(450);
            e.HasOne(r => r.Payment).WithMany(p => p.Refunds).HasForeignKey(r => r.PaymentId).OnDelete(DeleteBehavior.Restrict);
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
        builder.Entity<Product>(e => { e.Property(p => p.Option1Name).HasMaxLength(40); e.Property(p => p.Option2Name).HasMaxLength(40); });
        builder.Entity<ProductVariant>(e =>
        {
            e.Ignore(v => v.Name);
            e.Property(v => v.Option1).HasMaxLength(60);
            e.Property(v => v.Option2).HasMaxLength(60);
            e.Property(v => v.SKU).HasMaxLength(64);
            e.Property(v => v.Barcode).HasMaxLength(64);
            e.Property(v => v.ImageUrl).HasMaxLength(500);
            e.HasIndex(v => new { v.ProductId, v.Option1, v.Option2 }).IsUnique().HasFilter("\"IsDeleted\" = false");
            e.HasIndex(v => v.Barcode).IsUnique().HasFilter("\"Barcode\" IS NOT NULL AND \"IsDeleted\" = false");
            e.ToTable(t => t.HasCheckConstraint("CK_ProductVariants_Stock", "\"StockQuantity\" >= 0"));
            e.HasOne(v => v.Product).WithMany(p => p.Variants).HasForeignKey(v => v.ProductId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<CartItem>().HasOne(i => i.Variant).WithMany().HasForeignKey(i => i.VariantId).OnDelete(DeleteBehavior.Restrict);
        builder.Entity<OrderItem>(e => { e.Property(i => i.VariantName).HasMaxLength(125); e.HasOne<ProductVariant>().WithMany().HasForeignKey(i => i.VariantId).OnDelete(DeleteBehavior.Restrict); });
        builder.Entity<ReturnItem>().HasOne<ProductVariant>().WithMany().HasForeignKey(i => i.VariantId).OnDelete(DeleteBehavior.Restrict);
        builder.Entity<StockMovement>(e =>
        {
            e.Property(m => m.Reference).HasMaxLength(60);
            e.Property(m => m.Note).HasMaxLength(300);
            e.Property(m => m.UserId).HasMaxLength(450);
            e.HasIndex(m => new { m.ProductId, m.CreatedAt });
            e.HasIndex(m => m.CreatedAt);
            e.HasOne(m => m.Product).WithMany().HasForeignKey(m => m.ProductId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(m => m.Variant).WithMany().HasForeignKey(m => m.VariantId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<Supplier>(e =>
        {
            e.Property(s => s.Name).HasMaxLength(120); e.Property(s => s.ContactName).HasMaxLength(120); e.Property(s => s.Phone).HasMaxLength(40);
            e.Property(s => s.Email).HasMaxLength(256); e.Property(s => s.Notes).HasMaxLength(1000);
        });
        builder.Entity<PurchaseOrder>(e =>
        {
            e.Property(p => p.Number).HasMaxLength(30); e.Property(p => p.Note).HasMaxLength(1000); e.Property(p => p.CreatedByUserId).HasMaxLength(450);
            e.HasIndex(p => p.Number).IsUnique();
            e.HasOne(p => p.Supplier).WithMany().HasForeignKey(p => p.SupplierId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<PurchaseOrderItem>(e =>
        {
            e.Property(i => i.Name).HasMaxLength(500);
            e.HasOne(i => i.PurchaseOrder).WithMany(p => p.Items).HasForeignKey(i => i.PurchaseOrderId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(i => i.Product).WithMany().HasForeignKey(i => i.ProductId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(i => i.Variant).WithMany().HasForeignKey(i => i.VariantId).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<DeliveryZone>(e => { e.Property(z => z.Name).HasMaxLength(80); e.Property(z => z.Areas).HasMaxLength(4000); });
        builder.Entity<Order>(e =>
        {
            e.Property(o => o.GuestEmail).HasMaxLength(256); e.Property(o => o.GuestKey).HasMaxLength(64);
            e.Property(o => o.DeliveryZoneName).HasMaxLength(80); e.Property(o => o.CourierReference).HasMaxLength(80);
            e.HasIndex(o => o.GuestEmail).HasFilter("\"GuestEmail\" IS NOT NULL");
            e.HasIndex(o => o.CreatedAt);
        });
        builder.Entity<NewsletterCampaign>(e => { e.Property(c => c.Subject).HasMaxLength(200); e.HasIndex(c => c.Status); });
        builder.Entity<NewsletterDelivery>(e =>
        {
            e.HasKey(d => new { d.CampaignId, d.SubscriberId });
            e.HasOne(d => d.Campaign).WithMany(c => c.Deliveries).HasForeignKey(d => d.CampaignId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(d => d.Subscriber).WithMany().HasForeignKey(d => d.SubscriberId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<AuditEntry>(e =>
        {
            e.Property(a => a.UserId).HasMaxLength(450); e.Property(a => a.UserName).HasMaxLength(200); e.Property(a => a.Area).HasMaxLength(60); e.Property(a => a.Action).HasMaxLength(80);
            e.Property(a => a.TargetId).HasMaxLength(200); e.Property(a => a.Details).HasMaxLength(2000); e.Property(a => a.IpAddress).HasMaxLength(60);
            e.HasIndex(a => a.CreatedAt);
        });
        builder.Entity<ErrorReport>(e =>
        {
            e.Property(r => r.Fingerprint).HasMaxLength(64); e.Property(r => r.Source).HasMaxLength(10); e.Property(r => r.Message).HasMaxLength(500);
            e.Property(r => r.Detail).HasMaxLength(8000); e.Property(r => r.Url).HasMaxLength(500);
            e.HasIndex(r => r.Fingerprint).IsUnique(); e.HasIndex(r => r.LastSeenAt);
        });
        builder.Entity<ApplicationUser>(e =>
        {
            e.Property(u => u.Permissions).HasMaxLength(300); e.Property(u => u.BagReminderToken).HasMaxLength(64);
            e.Property(u => u.BagReminders).HasDefaultValue(true).HasSentinel(true);
            e.HasIndex(u => u.BagReminderToken).IsUnique().HasFilter("\"BagReminderToken\" IS NOT NULL");
        });
        builder.Entity<UserSession>(e =>
        {
            e.Property(s => s.TokenHash).HasMaxLength(64); e.HasIndex(s => s.TokenHash).IsUnique();
            e.HasOne<ApplicationUser>().WithMany().HasForeignKey(s => s.UserId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<Cart>().HasIndex(c => c.UserId).IsUnique().HasFilter("\"IsDeleted\" = false");
        builder.Entity<Review>().HasIndex(r => new { r.ProductId, r.UserId }).IsUnique().HasFilter("\"IsDeleted\" = false");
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
