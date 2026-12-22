export interface UserInfo { id: string; email: string; firstName: string; lastName: string; phone?: string; phoneNumberConfirmed: boolean; roles: string[]; }
export interface AuthResponse { accessToken: string; refreshToken: string; expiresAt: string; user: UserInfo; }
export interface CategoryCrumb { id: string; name: string; }
export interface Category { id: string; name: string; description?: string; imageUrl?: string; parentCategoryId?: string; parentCategoryName?: string; isActive: boolean; productCount: number; totalProductCount: number; depth: number; childCount: number; path: CategoryCrumb[]; }
/** Categories nest up to five levels deep. */
export const MAX_CATEGORY_DEPTH = 5;
export interface CategoryNode { id: string; name: string; description?: string; imageUrl?: string; parentCategoryId?: string; isActive: boolean; productCount: number; totalProductCount: number; depth: number; children: CategoryNode[]; }
export interface Brand { id: string; name: string; description?: string; logoUrl?: string; isActive: boolean; }
export interface ProductImage { id: string; url: string; isPrimary: boolean; sortOrder: number; }
export interface Product { id: string; name: string; slug: string; description?: string; sku: string; barcode?: string | null; price: number; discountPrice?: number; effectivePrice: number; stockQuantity: number; categoryId: string; categoryName?: string; categoryPath?: CategoryCrumb[]; brandId?: string; brandName?: string; isActive: boolean; isFeatured: boolean; averageRating: number; reviewCount: number; images: ProductImage[]; primaryImageUrl?: string; createdAt: string; }
export interface PagedResult<T> { items: T[]; page: number; pageSize: number; totalCount: number; totalPages: number; }
export interface CartItem { id: string; productId: string; productName: string; productSlug?: string; productImage?: string; unitPrice: number; quantity: number; total: number; stockQuantity: number; }
export interface Cart { id: string; items: CartItem[]; subTotal: number; totalItems: number; }
export interface Address { id: string; fullName: string; phone: string; street: string; city: string; state: string; zipCode: string; country: string; isDefault: boolean; }
export interface Review { id: string; productId: string; userId: string; userName: string; rating: number; comment?: string; createdAt: string; }
export interface OrderItem { id: string; productId: string; productName: string; productSlug?: string; productImage?: string; unitPrice: number; quantity: number; total: number; }
export interface DeliveryPartner { id: string; name: string; phone?: string; email?: string; trackingUrlTemplate?: string; notes?: string; isActive: boolean; }
export interface ReturnItem { id: string; orderItemId: string; productId: string; productName: string; quantity: number; unitPrice: number; }
export interface ReturnRequest { id: string; orderId: string; orderNumber: string; userId: string; customerName?: string; customerPhone?: string; status: number; reason: string; adminNote?: string; pickupPartnerId?: string; pickupPartnerName?: string; pickupManName?: string; pickupManPhone?: string; refundAmount?: number; completedAt?: string; items: ReturnItem[]; createdAt: string; updatedAt?: string; }
export interface Order { id: string; orderNumber: string; userId: string; customerName?: string; customerEmail?: string; status: number; paymentStatus: number; paymentMethod: number; subTotal: number; shippingCost: number; tax: number; discount: number; total: number; shippingAddressId?: string; shippingAddress?: Address; notes?: string; couponCode?: string; items: OrderItem[]; createdAt: string; deliveryPartnerId?: string; deliveryPartnerName?: string; deliveryManName?: string; deliveryManPhone?: string; trackingNumber?: string; trackingUrl?: string; expectedDeliveryAt?: string; shippedAt?: string; outForDeliveryAt?: string; deliveredAt?: string; deliveredTo?: string; refundedAmount?: number; returns?: ReturnRequest[]; }
