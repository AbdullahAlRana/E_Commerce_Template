import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Cart, Product } from '../../core/models';
import { CartService } from '../../core/services/cart.service';
import { GuestOrderService } from '../../core/services/guest-order.service';
import { id, product, shirt } from '../../testing';
import { CheckoutComponent } from './checkout.component';

const api = environment.apiUrl, COOKIE = 'everyday_guest_cart';
const cookie = () => document.cookie.split('; ').find(c => c.startsWith(COOKIE + '='))?.split('=')[1] ?? '';

describe('From bag to order, without an account', () => {
  let http: HttpTestingController, bag: CartService;
  let stock: Record<string, Product>;
  /** Answers product look-ups with what is in `stock` now. */
  const serve = () => http.match(r => r.method === 'GET' && r.url.startsWith(`${api}/products/`)).forEach(r => { const p = stock[r.request.url.split('/').pop()!]; if (p) r.flush(p); else r.flush(null, { status: 404, statusText: 'Not found' }); });
  const put = (productId: string, quantity: number, variantId?: string) => { let error = ''; bag.add(productId, quantity, variantId).subscribe({ error: e => error = e.message }); serve(); serve(); http.match(r => r.url.endsWith('/cart-adds')).forEach(r => r.flush(null)); return error; };

  beforeEach(() => {
    localStorage.clear(); document.cookie = `${COOKIE}=; Path=/; Max-Age=0`;
    stock = { [id(1)]: shirt(), [id(2)]: product({ id: id(2), name: 'Mug', slug: 'mug', effectivePrice: 8, price: 8 }) };
    TestBed.configureTestingModule({ imports: [CheckoutComponent], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController); bag = TestBed.inject(CartService);
  });

  it('keeps each option as its own line, at its own price', () => {
    put(id(1), 1, id(11)); put(id(1), 2, id(12)); put(id(2), 1);
    expect(bag.current!.items.map(i => [i.productName, i.variantName, i.unitPrice, i.quantity])).toEqual([['T-shirt', 'S', 20, 1], ['T-shirt', 'L', 25, 2], ['Mug', undefined, 8, 1]]);
    expect(bag.current!.subTotal).toBe(78);
    expect(cookie()).toBe(`${id(1)}_${id(11)}_1.${id(1)}_${id(12)}_2.${id(2)}__1`);
  });

  it('refuses a product with options until one is chosen, and more than there is', () => {
    expect(put(id(1), 1)).toContain('Choose an option');
    expect(put(id(1), 3, id(12))).toContain('not currently available');
    expect(cookie()).toBe('');
  });

  it('still reads bags saved before products had options, and drops what can no longer be bought', () => {
    document.cookie = `${COOKIE}=${encodeURIComponent(JSON.stringify([{ productId: id(1), quantity: 1 }, { productId: id(2), quantity: 9 }, { productId: id(3), quantity: 1 }]))}; Path=/`;
    let cart!: Cart; bag.load().subscribe(c => cart = c); serve();
    expect(cart.items.map(i => [i.productName, i.quantity])).toEqual([['Mug', 5]]);
  });

  it('sends the order as shown, keeps its key and empties the bag', async () => {
    put(id(1), 2, id(12));
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(CheckoutComponent), page = fixture.componentInstance;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.detectChanges(); serve();
    Object.assign(page.address, { fullName: 'Lea Test', phone: '+8801700000000', street: '1 Test Road', city: 'Dhaka', state: 'Dhaka', zipCode: '1200', country: 'Bangladesh' });
    page.quoteSoon(); vi.advanceTimersByTime(400);
    const quote = http.expectOne(`${api}/delivery/quote`);
    expect(quote.request.body).toEqual({ city: 'Dhaka', state: 'Dhaka', subTotal: 50 });
    quote.flush({ fee: 6, zone: 'City', minDays: 1, maxDays: 2 });
    vi.useRealTimers();

    page.placeOrder();
    expect(page.error).toContain('email');
    http.expectNone(`${api}/guest-orders`);

    page.email = 'lea@example.test'; page.placeOrder(); page.placeOrder();
    const order = http.expectOne(`${api}/guest-orders`);
    expect(order.request.body).toMatchObject({ email: 'lea@example.test', items: [{ productId: id(1), variantId: id(12), quantity: 2 }], expectedTotal: 61 });
    order.flush({ id: id(50), guestKey: 'secret' });
    expect(navigate).toHaveBeenCalledWith(['/guest-order', id(50)]);
    expect(TestBed.inject(GuestOrderService).has(id(50))).toBe(true);
    expect(cookie()).toBe('');
    TestBed.inject(GuestOrderService).get(id(50)).subscribe();
    expect(http.expectOne(`${api}/guest-orders/${id(50)}`).request.headers.get('X-Order-Key')).toBe('secret');
  });

  it('says why an order was refused and leaves the bag as it was', () => {
    put(id(2), 1);
    const fixture = TestBed.createComponent(CheckoutComponent), page = fixture.componentInstance;
    fixture.detectChanges(); serve();
    page.email = 'lea@example.test';
    Object.assign(page.address, { fullName: 'a', phone: 'b', street: 'c', city: 'd', state: 'e', zipCode: 'f', country: 'g' });
    page.placeOrder();
    http.expectOne(`${api}/guest-orders`).flush({ message: 'Mug just sold out.' }, { status: 400, statusText: 'Bad Request' });
    serve();
    expect(page.error).toBe('Mug just sold out.');
    expect(page.placing).toBe(false);
    expect(cookie()).toBe(`${id(2)}__1`);
  });
});
