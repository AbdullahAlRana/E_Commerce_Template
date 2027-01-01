using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.Settings;

public sealed class StoreSettingsDto
{
    public string StoreName { get; set; } = string.Empty;
    public string Currency { get; set; } = "USD";
    public string Language { get; set; } = "en";
    public decimal TaxRate { get; set; }
    public string TaxLabel { get; set; } = "Tax";
    public decimal ShippingFlatRate { get; set; }
    public decimal? FreeShippingThreshold { get; set; }
    /// <summary>Delivery areas are set up, so what delivery costs depends on the address.</summary>
    public bool DeliveryByArea { get; set; }
    public decimal LoyaltySpendPerPoint { get; set; }
    public decimal LoyaltyPointValue { get; set; }
    public decimal PosMaxCashierDiscountPercent { get; set; }
    public bool PosCashierCanRefund { get; set; }
    public int LowStockThreshold { get; set; }
    public int BagReminderHours { get; set; }
    public bool BagReminderSms { get; set; }
    public bool RequireStaffTwoStep { get; set; }
    public string? ReceiptFooter { get; set; }
    public string? LegalName { get; set; }
    public string? SupportEmail { get; set; }
    public string? SupportPhone { get; set; }
    public string? SupportHours { get; set; }
    public string? Address { get; set; }
    public string? Instagram { get; set; }
    public string? Facebook { get; set; }
    public string? Pinterest { get; set; }
    public string? TikTok { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class UpdateStoreSettingsRequest
{
    [Required, StringLength(80, MinimumLength = 1)] public string StoreName { get; set; } = string.Empty;
    [Required, RegularExpression("^[A-Za-z]{3}$", ErrorMessage = "Currency must be a three-letter ISO 4217 code.")] public string Currency { get; set; } = "USD";
    [Required, RegularExpression("^[a-z]{2}(-[A-Z]{2})?$", ErrorMessage = "Language must be a code such as 'en' or 'bn'.")] public string Language { get; set; } = "en";
    [Range(typeof(decimal), "0", "1", ErrorMessage = "Tax rate must be between 0% and 100%.")] public decimal TaxRate { get; set; }
    [Required, StringLength(24, MinimumLength = 1)] public string TaxLabel { get; set; } = "Tax";
    [Range(typeof(decimal), "0", "1000000")] public decimal ShippingFlatRate { get; set; }
    [Range(typeof(decimal), "0", "100000000")] public decimal? FreeShippingThreshold { get; set; }
    [Range(typeof(decimal), "0.01", "100000000")] public decimal LoyaltySpendPerPoint { get; set; } = 100m;
    [Range(typeof(decimal), "0", "1000000")] public decimal LoyaltyPointValue { get; set; }
    [Range(typeof(decimal), "0", "100")] public decimal PosMaxCashierDiscountPercent { get; set; }
    public bool PosCashierCanRefund { get; set; }
    [Range(0, 100000)] public int LowStockThreshold { get; set; } = 5;
    /// <summary>Zero turns bag reminders off.</summary>
    [Range(0, 48)] public int BagReminderHours { get; set; } = 4;
    public bool BagReminderSms { get; set; }
    public bool RequireStaffTwoStep { get; set; }
    [StringLength(240)] public string? ReceiptFooter { get; set; }
    [StringLength(120)] public string? LegalName { get; set; }
    [StringLength(256), RegularExpression(@"^\s*([^\s@]+@[^\s@]+\.[^\s@]+)?\s*$", ErrorMessage = "Enter a valid support email address.")] public string? SupportEmail { get; set; }
    [StringLength(40), RegularExpression(@"^[0-9+() .\-]*$", ErrorMessage = "A phone number can have digits, spaces, +, - and brackets.")] public string? SupportPhone { get; set; }
    [StringLength(80)] public string? SupportHours { get; set; }
    [StringLength(300)] public string? Address { get; set; }
    [StringLength(300), RegularExpression(@"^\s*(https://\S+)?\s*$", ErrorMessage = "Social links must start with https://")] public string? Instagram { get; set; }
    [StringLength(300), RegularExpression(@"^\s*(https://\S+)?\s*$", ErrorMessage = "Social links must start with https://")] public string? Facebook { get; set; }
    [StringLength(300), RegularExpression(@"^\s*(https://\S+)?\s*$", ErrorMessage = "Social links must start with https://")] public string? Pinterest { get; set; }
    [StringLength(300), RegularExpression(@"^\s*(https://\S+)?\s*$", ErrorMessage = "Social links must start with https://")] public string? TikTok { get; set; }
}
