import { Product } from './core/models';

/** Made-up ids in the shape the API uses. */
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const product = (change: Partial<Product> = {}): Product => ({
  id: id(1), name: 'T-shirt', slug: 't-shirt', sku: 'TEE', price: 20, effectivePrice: 20, stockQuantity: 5, categoryId: id(9), isActive: true, isFeatured: false,
  averageRating: 0, reviewCount: 0, images: [], createdAt: '2026-01-01T00:00:00Z', ...change
});
/** S has 3 left; L has 2 left and costs 5 more. */
export const shirt = (change: Partial<Product> = {}) => product({
  option1Name: 'Size', variants: [
    { id: id(11), option1: 'S', option2: '', name: 'S', sku: 'TEE-S', barcode: '111', priceExtra: 0, stockQuantity: 3 },
    { id: id(12), option1: 'L', option2: '', name: 'L', sku: 'TEE-L', barcode: '222', priceExtra: 5, stockQuantity: 2 }
  ], ...change
});
