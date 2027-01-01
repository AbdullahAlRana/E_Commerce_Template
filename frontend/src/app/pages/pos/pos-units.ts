import { Product } from '../../core/models';

const round = (n: number) => Math.round(n * 100) / 100;

/** One thing that can be put on a ticket: a product, or one option of it with its own price, stock and barcode. */
export interface Unit extends Product { productId: string; variantId?: string; }

/** What of a product can be sold: itself, or each of its options. */
export function unitsOf(p: Product): Unit[] {
  if (!p.variants?.length) return [{ ...p, productId: p.id }];
  return p.variants.map(v => ({ ...p, id: v.id, productId: p.id, variantId: v.id, variants: undefined, name: `${p.name} (${v.name})`, sku: v.sku, barcode: v.barcode, price: round(p.price + v.priceExtra), effectivePrice: round(p.effectivePrice + v.priceExtra), stockQuantity: v.stockQuantity, primaryImageUrl: v.imageUrl ?? p.primaryImageUrl }));
}
/** The product with units taken off its stock, given by option or by product. */
export function less(p: Product, taken: Map<string, number>): Product {
  if (!p.variants?.length) return taken.has(p.id) ? { ...p, stockQuantity: Math.max(0, p.stockQuantity - taken.get(p.id)!) } : p;
  const variants = p.variants.map(v => taken.has(v.id) ? { ...v, stockQuantity: Math.max(0, v.stockQuantity - taken.get(v.id)!) } : v);
  return { ...p, variants, stockQuantity: variants.reduce((n, v) => n + v.stockQuantity, 0) };
}
/** Every word typed is somewhere in the product's texts, in any order; hyphens and plurals don't matter ("t shirts" finds "T-Shirt"). */
export function matches(typed: string, texts: (string | null | undefined)[]): boolean {
  const flat = (s: string) => s.toLowerCase().replace(/[-'’]/g, '');
  const all = flat(texts.filter(Boolean).join(' ')), words = flat(typed).split(/\s+/).filter(Boolean);
  return !!words.length && words.every(w => all.includes(w) || (w.length > 3 && w.endsWith('s') && all.includes(w.slice(0, -1))));
}
