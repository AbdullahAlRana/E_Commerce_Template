using ECommerce.Application.DTOs.Pos;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Addresses;
using ECommerce.Application.DTOs.Auth;
using ECommerce.Application.DTOs.Brands;
using ECommerce.Application.DTOs.Cart;
using ECommerce.Application.DTOs.Categories;
using ECommerce.Application.DTOs.Coupons;
using ECommerce.Application.DTOs.DeliveryPartners;
using ECommerce.Application.DTOs.Orders;
using ECommerce.Application.DTOs.Returns;
using ECommerce.Application.DTOs.Products;
using ECommerce.Application.DTOs.Reviews;
using ECommerce.Application.DTOs.Users;
using ECommerce.Domain.Enums;

namespace ECommerce.Application.Services.Interfaces;

public interface IAuthService
{
    Task<RegistrationResponse> RegisterAsync(RegisterRequest request, CancellationToken ct = default);
    Task<AuthResponse> LoginAsync(LoginRequest request, CancellationToken ct = default);
    Task<AuthResponse> ExternalLoginAsync(string provider, string providerKey, string email, bool emailVerified, string firstName, string lastName, CancellationToken ct = default);
    Task<AuthResponse> RefreshAsync(string refreshToken, CancellationToken ct = default);
    Task EndSessionAsync(string refreshToken, CancellationToken ct = default);
    Task<AuthResponse> ConfirmEmailAsync(string email, string token, CancellationToken ct = default);
    Task ResendEmailConfirmationAsync(string email, string? returnUrl, CancellationToken ct = default);
    Task ForgotPasswordAsync(string email, CancellationToken ct = default);
    Task ResetPasswordAsync(string email, string token, string newPassword, CancellationToken ct = default);
    Task SendPhoneLoginCodeAsync(string phoneNumber, CancellationToken ct = default);
    Task<AuthResponse> LoginWithPhoneAsync(string phoneNumber, string code, CancellationToken ct = default);
    Task SendPhoneVerificationCodeAsync(string userId, string phoneNumber, CancellationToken ct = default);
    Task ConfirmPhoneAsync(string userId, string phoneNumber, string code, CancellationToken ct = default);
}

public interface IEmailSender
{
    Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default);
    /// <summary>For newsletters and reminders: mail programs show their own unsubscribe button for it.</summary>
    Task SendWithUnsubscribeAsync(string recipient, string subject, string htmlBody, string unsubscribeLink, CancellationToken ct = default) => SendAsync(recipient, subject, htmlBody, ct);
}

public interface ISmsSender
{
    Task SendAsync(string phoneNumber, string message, CancellationToken ct = default);
}

public interface ICategoryService
{
    Task<PagedResult<CategoryDto>> GetAllAsync(int page, int pageSize, string? search, bool includeInactive, CancellationToken ct = default);
    Task<CategoryDto?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<IReadOnlyList<CategoryTreeNode>> GetTreeAsync(bool includeInactive, CancellationToken ct = default);
    Task<IReadOnlyList<Guid>> GetWithDescendantsAsync(Guid id, CancellationToken ct = default);
    Task<CategoryDto?> MoveAsync(Guid id, Guid? parentId, CancellationToken ct = default);
    Task<CategoryDto> CreateAsync(CreateCategoryRequest request, CancellationToken ct = default);
    Task<CategoryDto?> UpdateAsync(Guid id, UpdateCategoryRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken ct = default);
}

public interface IBrandService
{
    Task<PagedResult<BrandDto>> GetAllAsync(int page, int pageSize, string? search, bool includeInactive, CancellationToken ct = default);
    Task<BrandDto?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<BrandDto> CreateAsync(CreateBrandRequest request, CancellationToken ct = default);
    Task<BrandDto?> UpdateAsync(Guid id, UpdateBrandRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken ct = default);
}

public interface IProductService
{
    Task<PagedResult<ProductDto>> GetAllAsync(int page, int pageSize, string? search, Guid? categoryId, Guid? brandId, decimal? minPrice, decimal? maxPrice, bool? featured, string? sort, bool includeInactive = false, bool? active = null, string? stock = null, CancellationToken ct = default);
    Task<ProductDto?> GetByIdAsync(Guid id, bool includeInactive = false, CancellationToken ct = default);
    Task<ProductDto?> GetBySlugAsync(string slug, bool includeInactive = false, CancellationToken ct = default);
    Task<HomeProductsDto> GetHomeAsync(CancellationToken ct = default);
    Task<IReadOnlyList<ProductDto>> GetRelatedAsync(Guid id, int take, CancellationToken ct = default);
    Task<byte[]> ExportCsvAsync(CancellationToken ct = default);
    Task<SuggestionsDto> GetBoughtTogetherAsync(IReadOnlyCollection<Guid> productIds, int take, CancellationToken ct = default);
    Task<ProductDto> CreateAsync(CreateProductRequest request, CancellationToken ct = default);
    Task<ProductDto?> UpdateAsync(Guid id, UpdateProductRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken ct = default);
}

public interface IProductImport
{
    /// <summary>Checks the file and, when asked and nothing is wrong with it, applies it.</summary>
    Task<ImportResultDto> RunAsync(string csv, bool apply, bool createMissing, CancellationToken ct = default);
}

public interface ICartService
{
    Task<CartDto> GetCartAsync(string userId, CancellationToken ct = default);
    Task<CartDto> AddItemAsync(string userId, AddToCartRequest request, CancellationToken ct = default);
    Task<CartDto> MergeGuestItemsAsync(string userId, MergeCartRequest request, CancellationToken ct = default);
    Task<CartDto> UpdateItemAsync(string userId, Guid itemId, UpdateCartItemRequest request, CancellationToken ct = default);
    Task<CartDto> RemoveItemAsync(string userId, Guid itemId, CancellationToken ct = default);
    Task ClearAsync(string userId, CancellationToken ct = default);
}

public interface IOrderService
{
    Task<OrderDto> CreateOrderAsync(string userId, CreateOrderRequest request, CancellationToken ct = default);
    Task<OrderDto> CreateGuestOrderAsync(GuestOrderRequest request, CancellationToken ct = default);
    /// <summary>The one-off customer id behind a guest's order link, or null when the key is wrong.</summary>
    Task<bool> IsGuestAsync(Guid orderId, CancellationToken ct = default);
    Task<string?> GuestIdAsync(Guid orderId, string? key, CancellationToken ct = default);
    Task<PagedResult<OrderDto>> GetMyOrdersAsync(string userId, int page, int pageSize, CancellationToken ct = default);
    Task<OrderDto?> GetByIdAsync(Guid id, string? userId, bool isAdmin, CancellationToken ct = default);
    Task<PagedResult<OrderDto>> GetAllAsync(int page, int pageSize, OrderStatus? status = null, string? search = null, CancellationToken ct = default);
    Task<Dictionary<string, int>> GetStatusCountsAsync(CancellationToken ct = default);
    Task<OrderDto?> UpdateStatusAsync(Guid id, UpdateOrderStatusRequest request, CancellationToken ct = default);
    /// <summary>A customer cancels their own order before it is packed. Null when it isn't their order.</summary>
    Task<OrderDto?> CancelOwnAsync(Guid id, string userId, CancellationToken ct = default);
    /// <summary>Progress of an online order for someone who knows its number and the customer's email.</summary>
    Task<OrderTrackingDto?> TrackAsync(string orderNumber, string email, CancellationToken ct = default);
    Task<byte[]> ExportCsvAsync(OrderStatus? status, string? search, CancellationToken ct = default);
    /// <summary>Cancels an online order that was never paid and returns its stock and coupon. False when it was paid or changed meanwhile.</summary>
    Task<bool> CancelUnpaidAsync(Guid id, CancellationToken ct = default);
    /// <summary>Sends the confirmation email of an online order, once its payment has arrived.</summary>
    Task SendPaidEmailAsync(Guid id, CancellationToken ct = default);
    Task<OrderDto?> UpdateDeliveryAsync(Guid id, UpdateDeliveryRequest request, CancellationToken ct = default);
}

public interface IDeliveryPartnerService
{
    Task<PagedResult<DeliveryPartnerDto>> GetAllAsync(int page, int pageSize, string? search, CancellationToken ct = default);
    Task<DeliveryPartnerDto?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<DeliveryPartnerDto> CreateAsync(CreateDeliveryPartnerRequest request, CancellationToken ct = default);
    Task<DeliveryPartnerDto?> UpdateAsync(Guid id, UpdateDeliveryPartnerRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken ct = default);
}

public interface IReturnService
{
    Task<ReturnRequestDto> CreateAsync(string userId, Guid orderId, CreateReturnRequest request, CancellationToken ct = default);
    Task<IReadOnlyList<ReturnRequestDto>> GetForOrderAsync(Guid orderId, string? userId, bool isStaff, CancellationToken ct = default);
    Task<PagedResult<ReturnRequestDto>> GetAllAsync(int page, int pageSize, ReturnStatus? status, string? search, CancellationToken ct = default);
    Task<ReturnRequestDto?> GetByIdAsync(Guid id, string? userId, bool isStaff, CancellationToken ct = default);
    Task<ReturnRequestDto?> UpdateAsync(Guid id, UpdateReturnRequest request, CancellationToken ct = default);
    Task<ReturnRequestDto?> CancelAsync(Guid id, string userId, CancellationToken ct = default);
}

public interface IAddressService
{
    Task<IReadOnlyList<AddressDto>> GetByUserAsync(string userId, CancellationToken ct = default);
    Task<AddressDto> CreateAsync(string userId, CreateAddressRequest request, CancellationToken ct = default);
    Task<AddressDto?> UpdateAsync(string userId, Guid id, CreateAddressRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(string userId, Guid id, CancellationToken ct = default);
}

public interface IReviewService
{
    Task<IReadOnlyList<ReviewDto>> GetByProductAsync(Guid productId, CancellationToken ct = default);
    Task<IReadOnlyList<ToReviewDto>> GetToReviewAsync(string userId, CancellationToken ct = default);
    Task<PagedResult<StaffReviewDto>> GetAllAsync(int page, int pageSize, int? rating, string? search, CancellationToken ct = default);
    Task<ReviewDto> CreateAsync(string userId, string userName, CreateReviewRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken ct = default);
}

public interface IWishlistService
{
    Task<IReadOnlyList<Guid>> GetProductIdsAsync(string userId, CancellationToken ct = default);
    Task AddAsync(string userId, Guid productId, CancellationToken ct = default);
    Task RemoveAsync(string userId, Guid productId, CancellationToken ct = default);
}

public interface ICouponService
{
    Task<PagedResult<CouponDto>> GetAllAsync(int page, int pageSize, CancellationToken ct = default);
    Task<CouponDto> CreateAsync(CreateCouponRequest request, CancellationToken ct = default);
    Task<CouponDto?> UpdateAsync(Guid id, UpdateCouponRequest request, CancellationToken ct = default);
    Task<bool> DeleteAsync(Guid id, CancellationToken ct = default);
    Task<(bool Valid, string? Message, decimal Discount)> ValidateAsync(ValidateCouponRequest request, CancellationToken ct = default);
}

public interface IUserService
{
    Task<PagedResult<UserDto>> GetAllAsync(int page, int pageSize, string? search = null, string? role = null, bool? active = null, CancellationToken ct = default);
    Task<UserDto?> GetByIdAsync(string id, CancellationToken ct = default);
    Task<bool> SetActiveAsync(string id, bool active, CancellationToken ct = default);
    Task<bool> AssignRoleAsync(string id, string role, CancellationToken ct = default);
    Task<bool> SetPermissionsAsync(string id, IReadOnlyCollection<string> permissions, CancellationToken ct = default);
    Task<bool> ResetTwoStepAsync(string id, CancellationToken ct = default);
    Task<bool> RemoveRoleAsync(string id, string role, CancellationToken ct = default);
}

public interface IAccountService
{
    Task<ECommerce.Application.DTOs.Account.AccountProfileDto> GetAsync(string userId, CancellationToken ct = default);
    Task<ECommerce.Application.DTOs.Account.AccountProfileDto> UpdateProfileAsync(string userId, ECommerce.Application.DTOs.Account.UpdateProfileRequest request, CancellationToken ct = default);
    Task<ECommerce.Application.DTOs.Auth.AuthResponse> ChangePasswordAsync(string userId, ECommerce.Application.DTOs.Account.ChangePasswordRequest request, CancellationToken ct = default);
    Task RequestEmailChangeAsync(string userId, ECommerce.Application.DTOs.Account.ChangeEmailRequest request, CancellationToken ct = default);
    Task ConfirmEmailChangeAsync(ECommerce.Application.DTOs.Account.ConfirmEmailChangeRequest request, CancellationToken ct = default);
    Task<ECommerce.Application.DTOs.Auth.AuthResponse> SignOutOtherSessionsAsync(string userId, CancellationToken ct = default);
    Task<object> ExportAsync(string userId, CancellationToken ct = default);
    Task DeleteAsync(string userId, ECommerce.Application.DTOs.Account.DeleteAccountRequest request, CancellationToken ct = default);
    // Admin
    Task<ECommerce.Application.DTOs.Account.CustomerDetailsDto?> GetCustomerDetailsAsync(string userId, CancellationToken ct = default);
    Task<ECommerce.Application.DTOs.Account.AccountProfileDto?> AdminUpdateAsync(string userId, ECommerce.Application.DTOs.Account.AdminUpdateUserRequest request, CancellationToken ct = default);
    Task<bool> SendPasswordResetAsync(string userId, CancellationToken ct = default);
    Task<bool> MarkEmailVerifiedAsync(string userId, CancellationToken ct = default);
    Task<bool> SignOutEverywhereAsync(string userId, CancellationToken ct = default);
    Task<bool> UnlockAsync(string userId, CancellationToken ct = default);
}

public interface INewsletterService
{
    Task SubscribeAsync(string email, string? source, CancellationToken ct = default);
    Task<bool> UnsubscribeAsync(string token, CancellationToken ct = default);
}

public interface IProductInsightsService
{
    /// <summary>Marks the page as open and returns how many people have it open, or null if the product is not for sale.</summary>
    Task<int?> CheckInAsync(Guid productId, Guid visitorId, CancellationToken ct = default);
    Task LeaveAsync(Guid productId, Guid visitorId, CancellationToken ct = default);
    Task<int> ViewersAsync(Guid productId, CancellationToken ct = default);
    Task<bool> RecordCartAddAsync(Guid productId, int quantity, CancellationToken ct = default);
    Task<ECommerce.Application.DTOs.Insights.StoreInsightsDto> GetStoreAsync(int days, CancellationToken ct = default);
    Task<ECommerce.Application.DTOs.Insights.ProductInsightsDto?> GetProductAsync(Guid productId, CancellationToken ct = default);
    Task<int> DeleteOldAsync(CancellationToken ct = default);
}

public interface IDashboardService
{
    Task<object> GetStatsAsync(CancellationToken ct = default);
}

public interface IStoreSettingsService
{
    Task<ECommerce.Application.DTOs.Settings.StoreSettingsDto> GetAsync(CancellationToken ct = default);
    Task<ECommerce.Application.DTOs.Settings.StoreSettingsDto> UpdateAsync(ECommerce.Application.DTOs.Settings.UpdateStoreSettingsRequest request, CancellationToken ct = default);
}

public interface IPosService
{
    Task<PosMembershipResponse> LookupMembershipAsync(string? email, string? phone, CancellationToken ct = default);
    Task<PosSaleResponse> RecordSaleAsync(PosActor actor, PosSaleRequest request, CancellationToken ct = default);
    Task<PagedResult<PosSaleSummaryDto>> GetSalesAsync(string? search, Guid? shiftId, bool reviewOnly, int page, int pageSize, CancellationToken ct = default);
    Task<PosSaleResponse?> GetSaleAsync(Guid id, CancellationToken ct = default);
    Task<decimal> PreviewRefundAsync(Guid orderId, PosRefundPreviewRequest request, CancellationToken ct = default);
    Task<PosSaleResponse> RefundAsync(PosActor actor, Guid orderId, PosRefundRequest request, CancellationToken ct = default);
    Task ClearReviewAsync(Guid orderId, CancellationToken ct = default);
    Task EmailReceiptAsync(Guid orderId, string email, CancellationToken ct = default);
    Task<ShiftReportDto?> GetCurrentShiftAsync(string registerName, CancellationToken ct = default);
    Task<ShiftReportDto> OpenShiftAsync(PosActor actor, OpenShiftRequest request, CancellationToken ct = default);
    Task<ShiftReportDto> AddMovementAsync(PosActor actor, Guid shiftId, CashMovementRequest request, CancellationToken ct = default);
    Task<ShiftReportDto> CloseShiftAsync(PosActor actor, Guid shiftId, CloseShiftRequest request, CancellationToken ct = default);
    Task<ShiftReportDto> GetShiftReportAsync(PosActor actor, Guid shiftId, CancellationToken ct = default);
    Task<PagedResult<ShiftSummaryDto>> GetShiftsAsync(PosActor actor, int page, int pageSize, CancellationToken ct = default);
}
