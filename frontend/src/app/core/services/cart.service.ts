import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, catchError, finalize, forkJoin, map, of, shareReplay, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Cart, CartItem } from '../models';
import { AuthService } from './auth.service';
import { ProductService } from './product.service';

type GuestCartLine = { productId: string; quantity: number };
const GUEST_CART_COOKIE = 'everyday_guest_cart';

@Injectable({ providedIn: 'root' })
export class CartService {
  private base = `${environment.apiUrl}/cart`;
  private cartSubject = new BehaviorSubject<Cart | null>(null);
  private syncInFlight: Observable<Cart> | null = null;
  cart$ = this.cartSubject.asObservable();

  constructor(private http: HttpClient, private auth: AuthService, private products: ProductService) {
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

  add(productId: string, quantity = 1): Observable<Cart> {
    if (this.auth.isLoggedIn) return this.http.post<Cart>(`${this.base}/items`, { productId, quantity }).pipe(tap(cart => this.cartSubject.next(cart)));
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return throwError(() => new Error('Choose a valid quantity.'));
    return this.products.get(productId).pipe(switchMap(product => {
      const guest = this.readGuestCart();
      const existing = guest.find(item => item.productId === productId);
      const nextQuantity = (existing?.quantity ?? 0) + quantity;
      if (!product.isActive || nextQuantity > product.stockQuantity) return throwError(() => new Error('This quantity is not currently available.'));
      if (!existing && guest.length >= 30) return throwError(() => new Error('Your bag has reached its item limit.'));
      if (existing) existing.quantity = nextQuantity;
      else guest.push({ productId, quantity });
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
    const item = guest.find(line => line.productId === itemId);
    if (!item) return throwError(() => new Error('Item not found.'));
    item.quantity = quantity;
    this.writeGuestCart(guest);
    return this.loadGuestCart();
  }

  remove(itemId: string): Observable<Cart> {
    if (this.auth.isLoggedIn) return this.http.delete<Cart>(`${this.base}/items/${itemId}`).pipe(tap(cart => this.cartSubject.next(cart)));
    this.writeGuestCart(this.readGuestCart().filter(item => item.productId !== itemId));
    return this.loadGuestCart();
  }

  clear(): Observable<void> {
    if (this.auth.isLoggedIn) return this.http.delete<void>(this.base).pipe(tap(() => this.cartSubject.next(null)));
    this.writeGuestCart([]);
    this.cartSubject.next({ id: 'guest', items: [], subTotal: 0, totalItems: 0 });
    return of(undefined);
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
    return forkJoin(items.map(line => this.products.get(line.productId).pipe(
      map(product => ({ line, product })),
      catchError(() => of(null))
    ))).pipe(map(results => {
      const available = results.filter((result): result is NonNullable<typeof result> => !!result && result.product.isActive && result.product.stockQuantity > 0);
      const validLines = available.map(({ line, product }) => ({ productId: line.productId, quantity: Math.min(line.quantity, product.stockQuantity) }));
      if (validLines.length !== items.length || validLines.some((line, index) => line.quantity !== items[index].quantity)) this.writeGuestCart(validLines);
      const cartItems: CartItem[] = available.map(({ line, product }) => ({
        id: product.id,
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        productImage: product.primaryImageUrl || product.images.find(image => image.isPrimary)?.url || product.images[0]?.url,
        unitPrice: product.effectivePrice,
        quantity: Math.min(line.quantity, product.stockQuantity),
        total: product.effectivePrice * Math.min(line.quantity, product.stockQuantity),
        stockQuantity: product.stockQuantity
      }));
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
      const parsed = JSON.parse(decodeURIComponent(raw)) as GuestCartLine[];
      return Array.isArray(parsed) ? parsed.filter(item => /^[\da-f-]{36}$/i.test(item.productId) && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 99).slice(0, 30) : [];
    } catch { return []; }
  }

  private writeGuestCart(items: GuestCartLine[]) {
    if (typeof document === 'undefined') return;
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${GUEST_CART_COOKIE}=${encodeURIComponent(JSON.stringify(items))}; Path=/; Max-Age=${items.length ? 60 * 60 * 24 * 30 : 0}; SameSite=Lax${secure}`;
  }
}
