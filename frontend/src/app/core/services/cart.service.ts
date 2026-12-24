import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, Observable, Subject, catchError, debounceTime, finalize, forkJoin, map, of, shareReplay, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Cart, CartItem, Product } from '../models';
import { AuthService } from './auth.service';
import { LiveService } from './live.service';
import { ProductService } from './product.service';

type GuestCartLine = { productId: string; variantId?: string; quantity: number };
const lineId = (productId: string, variantId?: string | null) => variantId ? `${productId}:${variantId}` : productId;
const GUEST_CART_COOKIE = 'everyday_guest_cart';

@Injectable({ providedIn: 'root' })
export class CartService {
  private base = `${environment.apiUrl}/cart`;
  private cartSubject = new BehaviorSubject<Cart | null>(null);
  private syncInFlight: Observable<Cart> | null = null;
  cart$ = this.cartSubject.asObservable();

  /** What changed in the bag by itself (a price, or less stock), in words. Shown until the shopper opens another page or changes the bag. */
  readonly notice = signal('');
  private stale = new Subject<void>();

  constructor(private http: HttpClient, private auth: AuthService, private products: ProductService, live: LiveService) {
    live.products$.subscribe(news => { if (this.current?.items.some(i => news.some(n => n.id === i.productId))) this.stale.next(); });
    live.resync$.subscribe(() => { if (this.current?.items.length) this.stale.next(); });
    this.stale.pipe(debounceTime(300), switchMap(() => { const before = this.current; return this.load().pipe(tap(now => this.explain(before, now)), catchError(() => of(null))); })).subscribe();
    this.auth.authenticated$.subscribe(() => this.syncGuestCart().subscribe({ next: cart => this.cartSubject.next(cart), error: () => undefined }));
    if (this.auth.isLoggedIn) this.syncGuestCart().subscribe({ next: cart => this.cartSubject.next(cart), error: () => undefined });
    // Don't keep showing the previous account's bag count after sign-out.
    this.auth.signedOut$.subscribe(() => this.cartSubject.next(null));
  }

  /** The server empties the cart when an order is placed; mirror that locally. */
  markOrdered() { this.cartSubject.next({ id: this.cartSubject.value?.id ?? '', items: [], subTotal: 0, totalItems: 0 }); }

  load(): Observable<Cart> {
    if (this.auth.isLoggedIn) return this.syncGuestCart();
    return this.loadGuestCart();
  }

  /** A product with options needs the chosen one; the API refuses it otherwise. */
  add(productId: string, quantity = 1, variantId?: string | null): Observable<Cart> {
    if (this.auth.isLoggedIn) return this.http.post<Cart>(`${this.base}/items`, { productId, variantId: variantId ?? undefined, quantity }).pipe(tap(cart => this.cartSubject.next(cart)));
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return throwError(() => new Error('Choose a valid quantity.'));
    return this.products.get(productId).pipe(switchMap(product => {
      const guest = this.readGuestCart();
      const existing = guest.find(item => item.productId === productId && (item.variantId ?? null) === (variantId ?? null));
      const variant = product.variants?.find(v => v.id === variantId);
      if (product.variants?.length ? !variant : variantId) return throwError(() => new Error('Choose an option on the product page first.'));
      const nextQuantity = (existing?.quantity ?? 0) + quantity;
      if (!product.isActive || nextQuantity > (variant ?? product).stockQuantity) return throwError(() => new Error('This quantity is not currently available.'));
      if (!existing && guest.length >= 30) return throwError(() => new Error('Your bag has reached its item limit.'));
      if (existing) existing.quantity = nextQuantity;
      else guest.push({ productId, variantId: variantId ?? undefined, quantity });
      this.writeGuestCart(guest);
      // Signed-in adds are counted by the server; a guest's bag exists only in this browser, so report it. Losing one is harmless.
      this.http.post(`${environment.apiUrl}/products/${productId}/cart-adds`, { quantity }).subscribe({ error: () => undefined });
      return this.loadGuestCart();
    }));
  }

  update(itemId: string, quantity: number): Observable<Cart> {
    if (this.auth.isLoggedIn) return this.http.put<Cart>(`${this.base}/items/${itemId}`, { quantity }).pipe(tap(cart => this.cartSubject.next(cart)));
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return throwError(() => new Error('Choose a valid quantity.'));
    const guest = this.readGuestCart();
    const item = guest.find(line => lineId(line.productId, line.variantId) === itemId);
    if (!item) return throwError(() => new Error('Item not found.'));
    item.quantity = quantity;
    this.writeGuestCart(guest);
    return this.loadGuestCart().pipe(tap(cart => { const now = cart.items.find(i => i.id === itemId); if (now && now.quantity < quantity) this.notice.set(`Only ${now.quantity} of ${now.productName} left.`); }));
  }

  remove(itemId: string): Observable<Cart> {
    if (this.auth.isLoggedIn) return this.http.delete<Cart>(`${this.base}/items/${itemId}`).pipe(tap(cart => this.cartSubject.next(cart)));
    this.writeGuestCart(this.readGuestCart().filter(item => lineId(item.productId, item.variantId) !== itemId));
    return this.loadGuestCart();
  }

  clear(): Observable<void> {
    if (this.auth.isLoggedIn) return this.http.delete<void>(this.base).pipe(tap(() => this.cartSubject.next(null)));
    this.writeGuestCart([]);
    this.cartSubject.next({ id: 'guest', items: [], subTotal: 0, totalItems: 0 });
    return of(undefined);
  }

  private explain(before: Cart | null, now: Cart) {
    const changes = (before?.items ?? []).flatMap(old => {
      const item = now.items.find(i => i.productId === old.productId && (i.variantId ?? null) === (old.variantId ?? null));
      const name = old.variantName ? `${old.productName} (${old.variantName})` : old.productName;
      if (!item || item.stockQuantity < 1) return [`${name} just sold out.`];
      if (item.stockQuantity < old.quantity) return [`Only ${item.stockQuantity} of ${name} left.`];
      if (item.unitPrice !== old.unitPrice) return [`${name} ${item.unitPrice < old.unitPrice ? 'just got cheaper' : 'has a new price'}.`];
      return [];
    });
    if (changes.length) this.notice.set(changes.join(' '));
  }

  get current() { return this.cartSubject.value; }

  private syncGuestCart(): Observable<Cart> {
    if (this.syncInFlight) return this.syncInFlight;
    const items = this.readGuestCart();
    if (!items.length) return this.http.get<Cart>(this.base).pipe(tap(cart => this.cartSubject.next(cart)));
    this.syncInFlight = this.http.post<Cart>(`${this.base}/merge`, { items }).pipe(
      tap(cart => { this.writeGuestCart([]); this.cartSubject.next(cart); }),
      finalize(() => this.syncInFlight = null),
      shareReplay({ bufferSize: 1, refCount: false })
    );
    return this.syncInFlight;
  }

  private loadGuestCart(): Observable<Cart> {
    const items = this.readGuestCart();
    if (!items.length) {
      const empty: Cart = { id: 'guest', items: [], subTotal: 0, totalItems: 0 };
      this.cartSubject.next(empty);
      return of(empty);
    }
    const chosen = (p: Product, line: GuestCartLine) => p.variants?.find(v => v.id === line.variantId);
    /** None when the line's option is gone, or when the product got options since it was added. */
    const left = (p: Product, line: GuestCartLine) => line.variantId || p.variants?.length ? chosen(p, line)?.stockQuantity ?? 0 : p.stockQuantity;
    return forkJoin(items.map(line => this.products.get(line.productId).pipe(
      map(product => ({ line, product })),
      // Only a product that is really gone leaves the bag; a dropped connection must not empty it.
      catchError((e: HttpErrorResponse) => e.status === 404 ? of(null) : throwError(() => e))
    ))).pipe(map(results => {
      const available = results.filter((result): result is NonNullable<typeof result> => !!result && result.product.isActive && left(result.product, result.line) > 0);
      const validLines = available.map(({ line, product }): GuestCartLine => ({ productId: line.productId, variantId: line.variantId, quantity: Math.min(line.quantity, left(product, line)) }));
      if (validLines.length !== items.length || validLines.some((line, index) => line.quantity !== items[index].quantity)) this.writeGuestCart(validLines);
      const cartItems: CartItem[] = available.map(({ line, product }) => {
        const variant = chosen(product, line), quantity = Math.min(line.quantity, left(product, line)), unitPrice = product.effectivePrice + (variant?.priceExtra ?? 0);
        return {
        id: lineId(product.id, line.variantId),
        productId: product.id,
        variantId: line.variantId,
        productName: product.name,
        variantName: variant?.name,
        productSlug: product.slug,
        productImage: variant?.imageUrl || product.primaryImageUrl || product.images.find(image => image.isPrimary)?.url || product.images[0]?.url,
        unitPrice,
        quantity,
        total: unitPrice * quantity,
        stockQuantity: left(product, line)
      }; });
      const cart: Cart = { id: 'guest', items: cartItems, subTotal: cartItems.reduce((sum, item) => sum + item.total, 0), totalItems: cartItems.reduce((sum, item) => sum + item.quantity, 0) };
      this.cartSubject.next(cart);
      return cart;
    }));
  }

  private readGuestCart(): GuestCartLine[] {
    if (typeof document === 'undefined') return [];
    const raw = document.cookie.split('; ').find(cookie => cookie.startsWith(`${GUEST_CART_COOKIE}=`))?.slice(GUEST_CART_COOKIE.length + 1);
    if (!raw) return [];
    try {
      const text = decodeURIComponent(raw);
      // "product_option_quantity" joined with dots, because a cookie holds 4 kB at most. Bags from before were stored as JSON.
      const parsed = text.startsWith('[') ? JSON.parse(text) as GuestCartLine[]
        : text.split('.').map(l => l.split('_')).map(([productId, variantId, quantity]) => ({ productId, variantId: variantId || undefined, quantity: Number(quantity) }));
      return Array.isArray(parsed) ? parsed.filter(item => /^[\da-f-]{36}$/i.test(item.productId) && (!item.variantId || /^[\da-f-]{36}$/i.test(item.variantId)) && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 99).slice(0, 30) : [];
    } catch { return []; }
  }

  private writeGuestCart(items: GuestCartLine[]) {
    if (typeof document === 'undefined') return;
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${GUEST_CART_COOKIE}=${items.map(i => `${i.productId}_${i.variantId ?? ''}_${i.quantity}`).join('.')}; Path=/; Max-Age=${items.length ? 60 * 60 * 24 * 30 : 0}; SameSite=Lax${secure}`;
  }
}
