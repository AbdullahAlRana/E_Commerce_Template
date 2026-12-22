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
    CardTerminal = 6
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
