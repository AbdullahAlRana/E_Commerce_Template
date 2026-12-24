namespace ECommerce.Domain.Enums;

public enum OrderStatus
{
    Pending = 0,
    Confirmed = 1,
    Processing = 2,
    Shipped = 3,
    Delivered = 4,
    Cancelled = 5,
    Refunded = 6,
    /// <summary>The parcel has left the last depot and is with the delivery person.</summary>
    OutForDelivery = 7
}

public enum ReturnStatus
{
    Requested = 0,
    Approved = 1,
    Rejected = 2,
    PickedUp = 3,
    Completed = 4,
    Cancelled = 5
}

public enum PaymentStatus
{
    Pending = 0,
    Paid = 1,
    Failed = 2,
    Refunded = 3
}

public enum PaymentMethod
{
    CashOnDelivery = 0,
    CreditCard = 1,
    DebitCard = 2,
    PayPal = 3,
    Stripe = 4,
    Cash = 5,
    CardTerminal = 6,
    /// <summary>Paid on the payment gateway's page: mobile wallet, card or internet banking.</summary>
    Online = 7
}

public enum OnlinePaymentStatus
{
    Started = 0,
    Paid = 1,
    /// <summary>Declined, cancelled or never finished. The gateway can still report it as paid later.</summary>
    NotPaid = 2,
    /// <summary>The gateway's answer doesn't match the order, or it flagged the payment as risky. Staff decide.</summary>
    Review = 3
}

public enum OnlineRefundStatus
{
    /// <summary>Sent, but the gateway hasn't answered. The money may or may not have moved.</summary>
    Requested = 0,
    Processing = 1,
    Done = 2,
    Failed = 3
}

public enum CashMovementType
{
    PayIn = 0,
    PayOut = 1
}

public enum CouponType
{
    Percentage = 0,
    FixedAmount = 1
}

public enum UserRole
{
    Customer = 0,
    Admin = 1,
    Employee = 2
}

public enum StockReason
{
    /// <summary>Stock the product started with.</summary>
    Opening = 0,
    OnlineOrder = 1,
    InStoreSale = 2,
    /// <summary>A cancelled or refunded order gave its items back.</summary>
    OrderCancelled = 3,
    Return = 4,
    InStoreRefund = 5,
    Delivery = 6,
    Correction = 7,
    Damaged = 8,
    Lost = 9,
    Import = 10
}

public enum PurchaseOrderStatus
{
    Draft = 0,
    Ordered = 1,
    PartlyReceived = 2,
    Received = 3,
    Cancelled = 4
}

public enum CampaignStatus
{
    Draft = 0,
    Scheduled = 1,
    Sending = 2,
    Sent = 3,
    Cancelled = 4
}
