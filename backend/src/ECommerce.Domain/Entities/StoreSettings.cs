namespace ECommerce.Domain.Entities;

/// <summary>Store-wide settings edited by administrators. There is exactly one row (Id = 1).</summary>
public sealed class StoreSettings
{
    public const int SingletonId = 1;
    public int Id { get; set; } = SingletonId;
    public string StoreName { get; set; } = "Everyday";
    /// <summary>ISO 4217 currency code used for all prices, orders and receipts.</summary>
    public string Currency { get; set; } = "USD";
    /// <summary>Default UI language (BCP 47 code such as "en" or "bn").</summary>
    public string Language { get; set; } = "en";
    /// <summary>Tax rate as a fraction between 0 and 1.</summary>
    public decimal TaxRate { get; set; } = 0.1m;
    public string TaxLabel { get; set; } = "Tax";
    public decimal ShippingFlatRate { get; set; } = 10m;
    /// <summary>Orders with a subtotal above this ship free. Null disables free shipping.</summary>
    public decimal? FreeShippingThreshold { get; set; } = 100m;
    /// <summary>Eligible spend needed for one loyalty point.</summary>
    public decimal LoyaltySpendPerPoint { get; set; } = 100m;
    /// <summary>Store credit one point is worth at the register. Zero turns redemption off.</summary>
    public decimal LoyaltyPointValue { get; set; }
    /// <summary>Largest discount (percent of the ticket) an employee may give. Zero keeps discounts administrator-only.</summary>
    public decimal PosMaxCashierDiscountPercent { get; set; }
    /// <summary>Whether employees, not only administrators, may refund POS sales.</summary>
    public bool PosCashierCanRefund { get; set; }
    public int LowStockThreshold { get; set; } = 5;
    /// <summary>Hours a bag must be left alone before its owner is reminded. Zero turns reminders off.</summary>
    public int BagReminderHours { get; set; } = 4;
    /// <summary>Also text customers with a verified phone number.</summary>
    public bool BagReminderSms { get; set; }
    /// <summary>Staff must set up two-step sign-in before they can use the Studio.</summary>
    public bool RequireStaffTwoStep { get; set; }
    public string? ReceiptFooter { get; set; } = "Thank you for shopping with us!";
    // How shoppers reach the store. Empty ones aren't shown.
    /// <summary>The registered business name, when it differs from the store name.</summary>
    public string? LegalName { get; set; }
    public string? SupportEmail { get; set; }
    public string? SupportPhone { get; set; }
    public string? SupportHours { get; set; }
    public string? Address { get; set; }
    public string? Instagram { get; set; }
    public string? Facebook { get; set; }
    public string? Pinterest { get; set; }
    public string? TikTok { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
