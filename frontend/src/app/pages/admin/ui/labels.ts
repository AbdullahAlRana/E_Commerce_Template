/** Display labels and badge tones for the API's numeric enums. */
export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'brand';

export const ORDER_STATUSES: { value: number; key: string; label: string; tone: Tone }[] = [
  { value: 0, key: 'Pending', label: 'Pending', tone: 'warning' },
  { value: 1, key: 'Confirmed', label: 'Confirmed', tone: 'info' },
  { value: 2, key: 'Processing', label: 'Processing', tone: 'info' },
  { value: 3, key: 'Shipped', label: 'Shipped', tone: 'brand' },
  { value: 7, key: 'OutForDelivery', label: 'Out for delivery', tone: 'brand' },
  { value: 4, key: 'Delivered', label: 'Delivered', tone: 'success' },
  { value: 5, key: 'Cancelled', label: 'Cancelled', tone: 'danger' },
  { value: 6, key: 'Refunded', label: 'Refunded', tone: 'neutral' }
];
export const RETURN_STATUSES: { value: number; key: string; label: string; tone: Tone }[] = [
  { value: 0, key: 'Requested', label: 'Requested', tone: 'warning' },
  { value: 1, key: 'Approved', label: 'Approved', tone: 'info' },
  { value: 2, key: 'Rejected', label: 'Rejected', tone: 'danger' },
  { value: 3, key: 'Picked up', label: 'Picked up', tone: 'brand' },
  { value: 4, key: 'Completed', label: 'Completed', tone: 'success' },
  { value: 5, key: 'Cancelled', label: 'Cancelled', tone: 'neutral' }
];
export const returnStatus = (v: number) => RETURN_STATUSES.find(s => s.value === v) ?? RETURN_STATUSES[0];
export const PAYMENT_STATUSES: { value: number; label: string; tone: Tone }[] = [
  { value: 0, label: 'Unpaid', tone: 'warning' },
  { value: 1, label: 'Paid', tone: 'success' },
  { value: 2, label: 'Failed', tone: 'danger' },
  { value: 3, label: 'Refunded', tone: 'neutral' }
];
export const PAYMENT_METHODS = ['Cash on delivery', 'Credit card', 'Debit card', 'PayPal', 'Stripe', 'Cash', 'Card terminal', 'Online payment'];

export const orderStatus = (v: number) => ORDER_STATUSES.find(s => s.value === v) ?? ORDER_STATUSES[0];
export const paymentStatus = (v: number) => PAYMENT_STATUSES.find(s => s.value === v) ?? PAYMENT_STATUSES[0];

export function stockTone(qty: number, low = 5): { label: string; tone: Tone } {
  if (qty <= 0) return { label: 'Out of stock', tone: 'danger' };
  if (qty <= low) return { label: `Low · ${qty}`, tone: 'warning' };
  return { label: `${qty} in stock`, tone: 'success' };
}

export function initials(name: string | undefined | null) {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Debounce helper for search boxes. */
export function debounce<T extends unknown[]>(fn: (...args: T) => void, ms = 300) {
  let handle: ReturnType<typeof setTimeout> | undefined;
  return (...args: T) => { clearTimeout(handle); handle = setTimeout(() => fn(...args), ms); };
}
