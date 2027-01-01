import { StoreSettingsService } from '../../core/services/store-settings.service';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { PhotoDirective } from '../../shared/photo.directive';
import { HttpClient } from '@angular/common/http';
import { Subject, Subscription, catchError, debounceTime, of, switchMap } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ChatService } from '../../core/services/chat.service';
import { GuestOrderService } from '../../core/services/guest-order.service';
import { environment } from '../../../environments/environment';
import { Component, DestroyRef, LOCALE_ID, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AddressService, CartService, OrderService, CouponService } from '../../core/services';
import { PaymentOptions, PaymentService } from '../../core/services/payment.service';
import { Address, Cart } from '../../core/models';
import { CurrencyPipe, NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({ selector: 'app-checkout', standalone: true, imports: [PhotoDirective, CurrencyPipe, NgFor, NgIf, FormsModule, RouterLink, BreadcrumbsComponent], template: `
  <app-breadcrumbs [items]="[{ label: 'Bag', link: '/cart' }, { label: 'Checkout' }]" />
  <div class="checkout-heading"><div><span class="eyebrow">Almost yours</span><h1>Checkout</h1></div><a routerLink="/cart" class="continue-link">← Back to bag</a></div>
  <div class="checkout-steps"><span class="step-done"><b>1</b> Bag</span><i></i><span class="step-active"><b>2</b> Delivery</span><i></i><span><b>3</b> Confirmation</span></div>
  <div *ngIf="loading" class="loading-panel">Preparing your checkout…</div>
  <div *ngIf="error" class="error-message checkout-error" role="alert">{{error}} <button *ngIf="failed" type="button" class="text-action" (click)="load()">Try again</button></div>
  <p *ngIf="cartSvc.notice()" class="bag-notice" role="status">{{cartSvc.notice()}} Your total is up to date.</p>
  <div *ngIf="!loading && cart?.items?.length" class="checkout-layout">
    <section class="checkout-form">
      <div *ngIf="guest" class="checkout-card surface"><div class="card-heading"><span class="step-number">✉</span><div><h2>Your email</h2><p>We send your confirmation and a private link to your order here.</p></div></div><label class="field-label" for="guest-email">Email address</label><input id="guest-email" class="field guest-email" type="email" autocomplete="email" maxlength="256" [(ngModel)]="email" placeholder="you@example.com" /><p class="payment-note">Have an account? <a routerLink="/login" [queryParams]="{ returnUrl: '/checkout' }">Sign in</a> to use your saved addresses{{settings.settings().loyaltyPointValue ? ' and points' : ''}}.</p></div>
      <div class="checkout-card surface"><div class="card-heading"><span class="step-number">01</span><div><h2>Delivery details</h2><p>Where should we send your order?</p></div></div>
        <div *ngIf="addresses.length && !addingAddress" class="address-selector"><label for="address" class="field-label">Saved address</label><select id="address" [(ngModel)]="addressId" (ngModelChange)="quoteSoon()" class="field"><option *ngFor="let a of addresses" [value]="a.id">{{a.fullName}} · {{a.street}}, {{a.city}}</option></select><button class="text-action" type="button" (click)="addingAddress = true; quoteSoon()">＋ Use a different address</button></div>
        <button *ngIf="!addresses.length && !addingAddress" class="text-action first-address" type="button" (click)="addingAddress = true">＋ Add delivery details</button>
        <div *ngIf="addingAddress || !addresses.length" class="address-fields"><div class="field-pair"><div><label class="field-label" for="full-name">Full name</label><input id="full-name" class="field" [(ngModel)]="address.fullName" autocomplete="name" placeholder="Name for delivery" /></div><div><label class="field-label" for="phone">Phone number</label><input id="phone" class="field" [(ngModel)]="address.phone" autocomplete="tel" type="tel" placeholder="For delivery updates" /></div></div><label class="field-label" for="street">Street address</label><input id="street" class="field" [(ngModel)]="address.street" autocomplete="street-address" placeholder="House number and street" /><div class="field-pair"><div><label class="field-label" for="city">City</label><input id="city" class="field" [(ngModel)]="address.city" (ngModelChange)="quoteSoon()" autocomplete="address-level2" /></div><div><label class="field-label" for="state">State / region</label><input id="state" class="field" [(ngModel)]="address.state" (ngModelChange)="quoteSoon()" autocomplete="address-level1" /></div></div><div class="field-pair"><div><label class="field-label" for="zip">Postal code</label><input id="zip" class="field" [(ngModel)]="address.zipCode" autocomplete="postal-code" /></div><div><label class="field-label" for="country">Country</label><input id="country" class="field" [(ngModel)]="address.country" autocomplete="country-name" /></div></div><button *ngIf="addresses.length" class="text-action" type="button" (click)="addingAddress = false; quoteSoon()">Use a saved address</button></div>
      </div>
      <div class="checkout-card surface"><div class="card-heading"><span class="step-number">02</span><div><h2>Payment</h2><p>Simple and secure, with no surprises.</p></div></div><label *ngIf="pay?.online" class="payment-option"><input type="radio" name="payment" [(ngModel)]="paymentMethod" [value]="7"><span><strong>Pay online</strong><small>bKash, Nagad, card or internet banking</small></span></label><label class="payment-option"><input type="radio" name="payment" [(ngModel)]="paymentMethod" [value]="0"><span><strong>Cash on delivery</strong><small>Pay when your order arrives</small></span></label><p *ngIf="paymentMethod === 7" class="payment-note">Next, you’ll pay on our payment partner’s secure page. We hold your items for {{pay?.minutesToPay}} minutes and never see your card details.<ng-container *ngIf="pay?.test">&ngsp;<strong>Test mode: no real money is taken.</strong></ng-container></p></div>
      <div class="checkout-card surface"><div class="card-heading"><span class="step-number">03</span><div><h2>Anything we should know?</h2><p>Delivery notes are optional.</p></div></div><textarea aria-label="Delivery notes" maxlength="1000" [(ngModel)]="notes" class="field notes-field" rows="3" placeholder="Gate code, preferred delivery time, and so on"></textarea></div>
      <div class="pay-total"><span>Total{{quoted ? '' : ' before delivery'}}</span><strong>{{total | currency}}</strong></div>
      <button (click)="placeOrder()" [disabled]="placing" class="button-primary place-order">{{placing ? (paymentMethod === 7 ? 'Opening the payment page…' : 'Placing your order…') : paymentMethod === 7 ? 'Continue to payment' : 'Place my order'}} <span *ngIf="!placing">→</span></button>
      <p class="terms-note">By placing this order, you agree to our store terms and delivery policy.</p>
      <button *ngIf="!auth.isStaff" type="button" class="text-action chat-link" (click)="chat.show()">A question first? Chat with us</button>
    </section>
    <aside class="summary surface"><button type="button" class="summary-toggle" (click)="summaryOpen = !summaryOpen" [attr.aria-expanded]="summaryOpen" aria-controls="checkout-summary"><span>{{summaryOpen ? 'Hide' : 'Show'}} order summary<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><small>{{cart?.totalItems}} {{cart?.totalItems === 1 ? 'item' : 'items'}} · codes{{maxPoints ? ' and points' : ''}}</small></span><strong>{{total | currency}}</strong></button><div id="checkout-summary" class="summary-body" [class.open]="summaryOpen"><span class="eyebrow">Your selection</span><h2>Order summary</h2><div class="order-items"><div *ngFor="let i of cart?.items" class="order-item"><img [photo]="i.productImage" sizes="48px" [alt]="i.productName"><div><strong>{{i.productName}}</strong><small>{{i.variantName ? i.variantName + ' · ' : ''}}Qty {{i.quantity}}</small></div><span>{{i.total | currency}}</span></div></div><div class="coupon-box"><label class="field-label" for="coupon">Have a little code?</label><div class="coupon-row"><input id="coupon" [(ngModel)]="couponCode" (ngModelChange)="couponEdited()" (keyup.enter)="applyCoupon()" class="field" placeholder="Enter code"><button type="button" (click)="applyCoupon()" [disabled]="!couponCode || applyingCoupon" class="button-secondary">{{applyingCoupon ? '…' : 'Apply'}}</button></div><p *ngIf="couponMsg" [class.error-text]="couponError" class="coupon-message">{{couponMsg}}</p></div><label *ngIf="maxPoints" class="points"><input type="checkbox" [(ngModel)]="usePoints"><span>Use {{maxPoints}} {{maxPoints === 1 ? 'point' : 'points'}}<small>Takes {{maxPoints * pointValue | currency}} off. You have {{points}}.</small></span></label><div class="summary-line"><span>Subtotal</span><strong>{{cart?.subTotal | currency}}</strong></div><div class="summary-line"><span>Delivery{{quote?.zone ? ' to ' + quote?.zone : ''}}</span><span>{{!quoted ? 'Enter your city' : shippingCost ? (shippingCost | currency) : 'Complimentary'}}</span></div><p *ngIf="arrives" class="arrives">Arrives {{arrives}}</p><div class="summary-line" *ngIf="discount"><span>Discount</span><span class="discount">−{{discount | currency}}</span></div><div class="summary-line" *ngIf="pointsOff"><span>Points</span><span class="discount">−{{pointsOff | currency}}</span></div><div class="summary-line"><span>Estimated {{settings.settings().taxLabel}}</span><span>{{tax | currency}}</span></div><div class="summary-total"><span>Total</span><strong>{{total | currency}}</strong></div><div class="summary-assurance">⌑ &nbsp; Your details stay private and protected</div></div></aside>
  </div>
  <div *ngIf="!loading && !failed && (!cart || !cart.items.length)" class="empty-state"><h2>Your bag is empty</h2><p>Add something lovely before checking out.</p><a routerLink="/products" class="button-primary">Explore the collection</a></div>
  `, styles: [`
    .checkout-heading{display:flex;justify-content:space-between;align-items:flex-end;margin:14px 0 20px}.checkout-heading h1{margin:6px 0 0}.continue-link{font-size:12px;color:var(--brand);padding-bottom:7px}.checkout-steps{display:flex;align-items:center;gap:12px;margin:0 0 27px;color:#a0a39b;font-size:11px}.checkout-steps span{display:flex;align-items:center;gap:7px}.checkout-steps b{display:grid;place-items:center;width:23px;height:23px;border-radius:50%;background:#eeeee9;font-size:10px}.checkout-steps .step-active,.checkout-steps .step-done{color:var(--brand);font-weight:600}.checkout-steps .step-active b,.checkout-steps .step-done b{background:var(--brand);color:white}.checkout-steps i{height:1px;background:var(--line);width:45px}.checkout-layout{display:grid;grid-template-columns:minmax(0,1fr) 365px;gap:24px;align-items:start}.checkout-form{display:grid;gap:14px}.checkout-card{padding:22px}.card-heading{display:flex;gap:12px;align-items:flex-start;margin-bottom:20px}.step-number{font-size:11px;color:var(--brand);font-weight:700;padding-top:4px}.card-heading h2{font-size:17px;margin:0 0 3px}.card-heading p{font-size:12px;color:var(--muted);margin:0}.address-selector{max-width:520px}.text-action{border:0;background:none;color:var(--brand);font-size:12px;padding:10px 0 0}.first-address{padding:0}.address-fields{display:grid;gap:13px}.address-fields>.field-label{margin-bottom:-6px}.field-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.field-pair .field-label{margin-top:0}.payment-option{display:flex;align-items:center;gap:12px;padding:14px;border:1px solid #ccd8cb;border-radius:5px;background:#f8faf6;position:relative;cursor:pointer}.payment-option+.payment-option{margin-top:10px}.payment-option:not(:has(:checked)){background:transparent;border-color:var(--line)}.payment-option input{accent-color:var(--brand);width:18px;height:18px}.payment-symbol{font-size:20px;color:var(--brand)}.payment-option strong,.payment-option small{display:block}.payment-option strong{font-size:12px}.payment-option small{font-size:11px;color:var(--muted);margin-top:2px}.payment-note,.terms-note{font-size:11px;color:var(--muted);margin:10px 0 0}.notes-field{resize:vertical}.place-order{width:100%;margin-top:3px}.terms-note{text-align:center;margin:0}.summary-toggle,.pay-total,.chat-link{display:none}.summary{padding:22px;position:sticky;top:145px}.summary h2{font-size:21px;margin:6px 0 14px}.order-items{max-height:235px;overflow:auto;border-bottom:1px solid var(--line)}.order-item{display:grid;grid-template-columns:48px 1fr auto;align-items:center;gap:10px;padding:9px 0}.order-item img{width:48px;height:52px;object-fit:cover;border-radius:4px;background:#f1f0ea}.order-item strong,.order-item small{display:block}.order-item strong{font-size:11px;line-height:1.4}.order-item small{font-size:10px;color:var(--muted);margin-top:3px}.order-item>span{font-size:11px;font-weight:600}.coupon-box{padding:15px 0 12px}.coupon-row{display:flex;gap:7px}.coupon-row .field{min-width:0}.coupon-row button{min-height:42px;padding-inline:13px}.coupon-message{font-size:11px;color:var(--brand);margin:6px 0 0}.coupon-message.error-text{color:var(--danger)}.summary-line,.summary-total{display:flex;justify-content:space-between;padding:8px 0;font-size:12px}.summary-line{color:var(--muted)}.summary-line strong{color:var(--ink)}.discount{color:var(--brand)}.summary-total{border-top:1px solid var(--line);margin-top:6px;padding-top:15px;font-size:13px}.summary-total strong{font-size:20px}.summary-assurance{text-align:center;color:var(--muted);font-size:10px;margin-top:10px}.guest-email{max-width:520px}.payment-note a{color:var(--brand);font-weight:600;text-decoration:underline}.points{display:flex;gap:10px;align-items:flex-start;margin:0 0 8px;padding:12px;border-radius:5px;background:#f8faf6;border:1px solid #ccd8cb;font-size:13px;cursor:pointer}.points input{width:18px;height:18px;margin:1px 0 0;accent-color:var(--brand)}.points small{display:block;color:var(--muted);font-size:12px}.arrives{margin:0 0 6px;font-size:12px;color:var(--brand)}.checkout-error{margin:-10px 0 18px}.loading-panel{text-align:center;padding:65px;color:var(--muted)}@media(max-width:850px){.checkout-layout{grid-template-columns:minmax(0,1fr) 310px;gap:14px}.checkout-card,.summary{padding:17px}}@media(max-width:700px){.checkout-layout{grid-template-columns:1fr}.summary{position:static;grid-row:1}.checkout-steps{justify-content:center}.checkout-steps i{width:25px}}@media(max-width:420px){.field-pair{grid-template-columns:1fr;gap:10px}.checkout-steps{gap:6px;font-size:10px}.checkout-steps i{width:15px}}
    @media(max-width:700px){.checkout-heading{margin:6px 0 14px}.checkout-steps{margin-bottom:18px;font-size:12.5px}.checkout-steps b{font-size:12px}.continue-link{font-size:14px}
      .summary{padding:0;overflow:hidden}.summary-toggle{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:62px;padding:10px 16px;border:0;background:#f1f4ed;color:var(--ink);text-align:start}.summary-toggle span{font-size:14.5px;font-weight:600;color:var(--brand-dark)}.summary-toggle svg{display:inline-block;margin-left:4px;vertical-align:-3px;transition:transform .2s}.summary-toggle[aria-expanded=true] svg{transform:rotate(180deg)}.summary-toggle small{display:block;color:var(--muted);font-size:13px;font-weight:400}.summary-toggle strong{font-size:18px}
      .summary-body{display:none;padding:16px}.summary-body.open{display:block;animation:open .2s ease}.summary-body>.eyebrow,.summary-body>h2{display:none}.order-items{max-height:none}@keyframes open{from{opacity:0;transform:translateY(-6px)}}
      .checkout-card{padding:18px 16px}.card-heading{margin-bottom:16px}.card-heading p,.step-number{font-size:13.5px}.card-heading h2{font-size:18px}.field-label{font-size:13.5px}.address-fields{gap:14px}.address-fields>.field-label{margin-bottom:-7px}.payment-option{border-radius:12px;padding:16px 14px}.payment-option strong{font-size:15px}.payment-option small,.payment-note,.terms-note,.summary-assurance,.arrives,.coupon-message{font-size:13px}.payment-option input{width:20px;height:20px}
      .order-item strong,.order-item>span{font-size:14px}.order-item small{font-size:13px}.summary-line,.summary-total{font-size:14.5px}.text-action{min-height:44px;font-size:14px}.field-pair{gap:14px 10px}
      .pay-total{display:flex;align-items:baseline;justify-content:space-between;padding:6px 4px 0;font-size:15px}.pay-total strong{font-size:22px}.place-order{min-height:54px!important;font-size:16px}.chat-link{display:block;margin:auto;padding:0 12px;text-decoration:underline;text-underline-offset:4px}
    }
    @media(max-width:420px){.field-pair{grid-template-columns:1fr}.field-pair:has(#city),.field-pair:has(#zip){grid-template-columns:1fr 1fr}}
    @media(prefers-reduced-motion:reduce){.summary-body.open{animation:none}}
  `] })
export class CheckoutComponent implements OnInit {
  readonly settings = inject(StoreSettingsService);
  cart: Cart | null = null;
  addresses: Address[] = [];
  addressId = '';
  paymentMethod = 0;
  pay: PaymentOptions | null = null;
  private payments = inject(PaymentService);
  couponCode = '';
  /** The code the discount below belongs to. Only this one goes with the order. */
  private applied = '';
  discount = 0;
  couponMsg = '';
  couponError = false;
  notes = '';
  failed = false; private destroy = inject(DestroyRef);
  loading = true; placing = false; applyingCoupon = false; error = '';
  addingAddress = false;
  /** Phones start with the form; the summary opens on request. */
  summaryOpen = false;
  address = { fullName: '', phone: '', street: '', city: '', state: '', zipCode: '', country: '' };
  constructor(readonly cartSvc: CartService, private addrSvc: AddressService, private orderSvc: OrderService, private couponSvc: CouponService, private router: Router) {}
  private http = inject(HttpClient);
  private guests = inject(GuestOrderService);
  readonly auth = inject(AuthService);
  readonly chat = inject(ChatService);
  private locale = inject(LOCALE_ID);
  /** Orders without an account: the bag and the order's key live in this browser. */
  get guest() { return !this.auth.isLoggedIn; }
  email = '';
  // Delivery, as the API will charge it for this address.
  quote: { fee: number; zone?: string; minDays?: number; maxDays?: number } | null = null;
  private quoteFor = new Subject<{ city: string; state: string; subTotal: number }>();
  private get place() { const a = this.addingAddress || !this.addresses.length ? this.address : this.addresses.find(x => x.id === this.addressId); return { city: a?.city.trim() ?? '', state: a?.state.trim() ?? '' }; }
  get quoted() { return !!this.quote && (!this.settings.settings().deliveryByArea || !!this.place.city); }
  get shippingCost() { return this.quote?.fee ?? (this.cart ? this.settings.shippingFor(this.cart.subTotal) : 0); }
  get arrives() {
    const q = this.quote; if (q?.maxDays == null || q.minDays == null || !this.quoted) return '';
    const day = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString(this.locale, { weekday: 'short', day: 'numeric', month: 'short' });
    return q.minDays === q.maxDays ? (q.maxDays ? 'by ' + day(q.maxDays) : 'today') : `${day(q.minDays)} – ${day(q.maxDays)}`;
  }
  // Points
  points = 0; usePoints = false;
  get pointValue() { return this.settings.settings().loyaltyPointValue; }
  get maxPoints() { return this.pointValue > 0 ? Math.min(this.points, Math.floor(((this.cart?.subTotal ?? 0) - this.discount) / this.pointValue + 1e-9)) : 0; }
  get pointsOff() { return this.usePoints ? Math.round(this.maxPoints * this.pointValue * 100) / 100 : 0; }
  get tax() { return this.settings.taxFor((this.cart?.subTotal ?? 0) - this.discount - this.pointsOff); }
  get total() { return Math.round(((this.cart?.subTotal ?? 0) - this.discount - this.pointsOff + this.shippingCost + this.tax) * 100) / 100; }
  quoteSoon() { if (this.cart?.items.length) this.quoteFor.next({ ...this.place, subTotal: this.cart.subTotal }); }
  ngOnInit() {
    this.quoteFor.pipe(debounceTime(300), switchMap(q => this.http.post<NonNullable<CheckoutComponent['quote']>>(`${environment.apiUrl}/delivery/quote`, q).pipe(catchError(() => of(null))))).subscribe(q => this.quote = q);
    if (!this.guest) this.http.get<{ points: number }>(`${environment.apiUrl}/loyalty/me`).subscribe({ next: r => this.points = r.points, error: () => undefined });
    this.payments.options().subscribe({ next: o => this.pay = o, error: () => undefined });
    this.load();
    this.cartSvc.notice.set('');
    // A price or stock change while this page is open: the total follows, and so does the discount.
    this.cartSvc.cart$.pipe(takeUntilDestroyed(this.destroy)).subscribe(c => { if (this.loading || this.placing || !c) return; const changed = c.subTotal !== this.cart?.subTotal; this.cart = c; if (changed) this.quoteSoon(); if (changed && this.applied) this.check(this.applied); });
    if (this.guest) { this.addingAddress = true; return; }
    this.addrSvc.getAll().subscribe({ next: a => { this.addresses = a; if (a.length) this.addressId = a.find(item => item.isDefault)?.id ?? a[0].id; else this.addingAddress = true; this.quoteSoon(); }, error: () => { this.addingAddress = true; } });
  }
  load() {
    this.loading = true; this.failed = false; this.error = '';
    this.cartSvc.load().subscribe({ next: c => { this.cart = c; this.loading = false; this.quoteSoon(); }, error: () => { this.error = 'We couldn’t load your bag.'; this.failed = true; this.loading = false; } });
  }
  /** Another code in the field: the old discount no longer counts until this one is applied. */
  couponEdited() { this.couponCheck?.unsubscribe(); this.applyingCoupon = false; this.applied = ''; this.discount = 0; this.couponMsg = ''; this.couponError = false; }
  private couponCheck?: Subscription;
  applyCoupon() { if (this.couponCode.trim()) this.check(this.couponCode.trim()); }
  private check(code: string) {
    if (!this.cart) return;
    this.couponCheck?.unsubscribe();
    this.applyingCoupon = true; this.couponError = false; this.couponMsg = '';
    this.couponCheck = this.couponSvc.validate(code, this.cart.subTotal).subscribe({
      next: r => { this.applied = r.valid ? code : ''; this.discount = r.valid ? r.discount : 0; this.couponError = !r.valid; this.couponMsg = r.message || (r.valid ? 'Code applied.' : 'That code could not be applied.'); this.applyingCoupon = false; },
      error: () => { this.applied = ''; this.discount = 0; this.couponError = true; this.couponMsg = 'We couldn’t check that code. Try again.'; this.applyingCoupon = false; }
    });
  }
  placeOrder() {
    if (this.placing) return;
    if (!this.cart?.items.length) { this.error = 'Your bag is empty.'; return; }
    const data: any = { paymentMethod: this.paymentMethod, notes: this.notes.trim() || undefined };
    if (this.guest) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())) { this.fail('Enter your email address, like name@example.com.'); return; }
      data.email = this.email.trim(); data.items = this.cart.items.map(i => ({ productId: i.productId, variantId: i.variantId || undefined, quantity: i.quantity }));
    }
    if (this.addingAddress || !this.addresses.length) {
      const required = ['fullName', 'phone', 'street', 'city', 'state', 'zipCode', 'country'] as const;
      const missing = required.some(key => !this.address[key].trim());
      if (missing) { this.fail('Please complete each delivery detail before placing your order.'); return; }
      data.shippingAddress = { ...this.address, isDefault: !this.addresses.length };
    } else if (this.addressId) data.shippingAddressId = this.addressId;
    if (this.applyingCoupon) { this.fail('We’re still checking your code. Try again in a moment.'); return; }
    if (this.couponCode.trim() && !this.applied && !this.couponError) { this.fail('Press Apply to use your code, or clear it to order without one.'); return; }
    if (this.applied) data.couponCode = this.applied;
    if (this.usePoints && this.maxPoints) data.redeemPoints = this.maxPoints;
    // The API refuses the order when its own total differs, so nobody pays more than this page says.
    if (this.quoted) data.expectedTotal = this.total;
    this.error = ''; this.placing = true;
    const guest = this.guest, page = guest ? '/guest-order' : '/account/orders';
    (guest ? this.guests.create(data) : this.orderSvc.create(data)).subscribe({
      next: o => {
        if (guest) this.cartSvc.clear().subscribe(); else this.cartSvc.markOrdered();
        if (this.paymentMethod !== 7) { this.router.navigate([page, o.id]); return; }
        // The order page takes over from here, so Back from the payment page lands there and not on an empty checkout.
        const show = (payment?: string) => this.router.navigate([page, o.id], { queryParams: payment ? { payment } : {}, replaceUrl: true });
        (guest ? this.guests : this.payments).start(o.id).subscribe({ next: r => show(r.paid ? 'success' : undefined).then(() => { if (r.url) location.assign(r.url); }), error: () => show('error') });
      },
      error: err => { this.placing = false; this.fail(err?.error?.message || 'We couldn’t place your order. Please check your bag and try again.'); this.cartSvc.load().subscribe({ next: c => { this.cart = c; this.quoteSoon(); }, error: () => undefined }); }
    });
  }
  /** The message is at the top, the button at the bottom. */
  private fail(text: string) { this.error = text; setTimeout(() => document.querySelector('.checkout-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }
}
