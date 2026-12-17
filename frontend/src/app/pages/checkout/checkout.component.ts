import { StoreSettingsService } from '../../core/services/store-settings.service';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { Component, OnInit, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AddressService, CartService, OrderService, CouponService } from '../../core/services';
import { Address, Cart } from '../../core/models';
import { CurrencyPipe, NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({ selector: 'app-checkout', standalone: true, imports: [CurrencyPipe, NgFor, NgIf, FormsModule, RouterLink, BreadcrumbsComponent], template: `
  <app-breadcrumbs [items]="[{ label: 'Bag', link: '/cart' }, { label: 'Checkout' }]" />
  <div class="checkout-heading"><div><span class="eyebrow">Almost yours</span><h1>Checkout</h1></div><a routerLink="/cart" class="continue-link">← Back to bag</a></div>
  <div class="checkout-steps"><span class="step-done"><b>1</b> Bag</span><i></i><span class="step-active"><b>2</b> Delivery</span><i></i><span><b>3</b> Confirmation</span></div>
  <div *ngIf="loading" class="loading-panel">Preparing your checkout…</div>
  <div *ngIf="error" class="error-message checkout-error" role="alert">{{error}}</div>
  <div *ngIf="!loading && cart?.items?.length" class="checkout-layout">
    <section class="checkout-form">
      <div class="checkout-card surface"><div class="card-heading"><span class="step-number">01</span><div><h2>Delivery details</h2><p>Where should we send your order?</p></div></div>
        <div *ngIf="addresses.length && !addingAddress" class="address-selector"><label for="address" class="field-label">Saved address</label><select id="address" [(ngModel)]="addressId" class="field"><option *ngFor="let a of addresses" [value]="a.id">{{a.fullName}} · {{a.street}}, {{a.city}}</option></select><button class="text-action" type="button" (click)="addingAddress = true">＋ Use a different address</button></div>
        <button *ngIf="!addresses.length && !addingAddress" class="text-action first-address" type="button" (click)="addingAddress = true">＋ Add delivery details</button>
        <div *ngIf="addingAddress || !addresses.length" class="address-fields"><div class="field-pair"><div><label class="field-label" for="full-name">Full name</label><input id="full-name" class="field" [(ngModel)]="address.fullName" autocomplete="name" placeholder="Name for delivery" /></div><div><label class="field-label" for="phone">Phone number</label><input id="phone" class="field" [(ngModel)]="address.phone" autocomplete="tel" type="tel" placeholder="For delivery updates" /></div></div><label class="field-label" for="street">Street address</label><input id="street" class="field" [(ngModel)]="address.street" autocomplete="street-address" placeholder="House number and street" /><div class="field-pair"><div><label class="field-label" for="city">City</label><input id="city" class="field" [(ngModel)]="address.city" autocomplete="address-level2" /></div><div><label class="field-label" for="state">State / region</label><input id="state" class="field" [(ngModel)]="address.state" autocomplete="address-level1" /></div></div><div class="field-pair"><div><label class="field-label" for="zip">Postal code</label><input id="zip" class="field" [(ngModel)]="address.zipCode" autocomplete="postal-code" /></div><div><label class="field-label" for="country">Country</label><input id="country" class="field" [(ngModel)]="address.country" autocomplete="country-name" /></div></div><button *ngIf="addresses.length" class="text-action" type="button" (click)="addingAddress = false">Use a saved address</button></div>
      </div>
      <div class="checkout-card surface"><div class="card-heading"><span class="step-number">02</span><div><h2>Payment</h2><p>Simple and secure, with no surprises.</p></div></div><label class="payment-option"><input type="radio" name="payment" [(ngModel)]="paymentMethod" [value]="0"><span class="payment-symbol">▤</span><span><strong>Cash on delivery</strong><small>Pay when your order arrives</small></span><span class="radio-mark"></span></label><p class="payment-note">Online card payments aren’t available yet. Your order is reserved with cash on delivery.</p></div>
      <div class="checkout-card surface"><div class="card-heading"><span class="step-number">03</span><div><h2>Anything we should know?</h2><p>Delivery notes are optional.</p></div></div><textarea [(ngModel)]="notes" class="field notes-field" rows="3" placeholder="Gate code, preferred delivery time, and so on"></textarea></div>
      <button (click)="placeOrder()" [disabled]="placing" class="button-primary place-order">{{placing ? 'Placing your order…' : 'Place my order'}} <span *ngIf="!placing">→</span></button>
      <p class="terms-note">By placing this order, you agree to our store terms and delivery policy.</p>
    </section>
    <aside class="summary surface"><span class="eyebrow">Your selection</span><h2>Order summary</h2><div class="order-items"><div *ngFor="let i of cart?.items" class="order-item"><img [src]="i.productImage || fallbackImage" [alt]="i.productName"><div><strong>{{i.productName}}</strong><small>Qty {{i.quantity}}</small></div><span>{{i.total | currency}}</span></div></div><div class="coupon-box"><label class="field-label" for="coupon">Have a little code?</label><div class="coupon-row"><input id="coupon" [(ngModel)]="couponCode" class="field" placeholder="Enter code"><button type="button" (click)="applyCoupon()" [disabled]="!couponCode || applyingCoupon" class="button-secondary">{{applyingCoupon ? '…' : 'Apply'}}</button></div><p *ngIf="couponMsg" [class.error-text]="couponError" class="coupon-message">{{couponMsg}}</p></div><div class="summary-line"><span>Subtotal</span><strong>{{cart?.subTotal | currency}}</strong></div><div class="summary-line"><span>Delivery</span><span>{{shippingCost ? (shippingCost | currency) : 'Complimentary'}}</span></div><div class="summary-line" *ngIf="discount"><span>Discount</span><span class="discount">−{{discount | currency}}</span></div><div class="summary-line"><span>Estimated {{settings.settings().taxLabel}}</span><span>{{tax | currency}}</span></div><div class="summary-total"><span>Total</span><strong>{{total | currency}}</strong></div><div class="summary-assurance">⌑ &nbsp; Your details stay private and protected</div></aside>
  </div>
  <div *ngIf="!loading && (!cart || !cart.items.length)" class="empty-state"><h2>Your bag is empty</h2><p>Add something lovely before checking out.</p><a routerLink="/products" class="button-primary">Explore the collection</a></div>
  `, styles: [`
    .checkout-heading{display:flex;justify-content:space-between;align-items:flex-end;margin:14px 0 20px}.checkout-heading h1{margin:6px 0 0}.continue-link{font-size:12px;color:var(--brand);padding-bottom:7px}.checkout-steps{display:flex;align-items:center;gap:12px;margin:0 0 27px;color:#a0a39b;font-size:11px}.checkout-steps span{display:flex;align-items:center;gap:7px}.checkout-steps b{display:grid;place-items:center;width:23px;height:23px;border-radius:50%;background:#eeeee9;font-size:10px}.checkout-steps .step-active,.checkout-steps .step-done{color:var(--brand);font-weight:600}.checkout-steps .step-active b,.checkout-steps .step-done b{background:var(--brand);color:white}.checkout-steps i{height:1px;background:var(--line);width:45px}.checkout-layout{display:grid;grid-template-columns:minmax(0,1fr) 365px;gap:24px;align-items:start}.checkout-form{display:grid;gap:14px}.checkout-card{padding:22px}.card-heading{display:flex;gap:12px;align-items:flex-start;margin-bottom:20px}.step-number{font-size:11px;color:var(--brand);font-weight:700;padding-top:4px}.card-heading h2{font-size:17px;margin:0 0 3px}.card-heading p{font-size:12px;color:var(--muted);margin:0}.address-selector{max-width:520px}.text-action{border:0;background:none;color:var(--brand);font-size:12px;padding:10px 0 0}.first-address{padding:0}.address-fields{display:grid;gap:13px}.field-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.field-pair .field-label{margin-top:0}.payment-option{display:flex;align-items:center;gap:12px;padding:14px;border:1px solid #ccd8cb;border-radius:5px;background:#f8faf6;position:relative;cursor:pointer}.payment-option input{accent-color:var(--brand)}.payment-symbol{font-size:20px;color:var(--brand)}.payment-option strong,.payment-option small{display:block}.payment-option strong{font-size:12px}.payment-option small{font-size:11px;color:var(--muted);margin-top:2px}.radio-mark{margin-left:auto;width:15px;height:15px;border-radius:50%;border:4px solid var(--brand)}.payment-note,.terms-note{font-size:11px;color:var(--muted);margin:10px 0 0}.notes-field{resize:vertical}.place-order{width:100%;margin-top:3px}.terms-note{text-align:center;margin:0}.summary{padding:22px;position:sticky;top:145px}.summary h2{font-size:21px;margin:6px 0 14px}.order-items{max-height:235px;overflow:auto;border-bottom:1px solid var(--line)}.order-item{display:grid;grid-template-columns:48px 1fr auto;align-items:center;gap:10px;padding:9px 0}.order-item img{width:48px;height:52px;object-fit:cover;border-radius:4px;background:#f1f0ea}.order-item strong,.order-item small{display:block}.order-item strong{font-size:11px;line-height:1.4}.order-item small{font-size:10px;color:var(--muted);margin-top:3px}.order-item>span{font-size:11px;font-weight:600}.coupon-box{padding:15px 0 12px}.coupon-row{display:flex;gap:7px}.coupon-row .field{min-width:0}.coupon-row button{min-height:42px;padding-inline:13px}.coupon-message{font-size:11px;color:var(--brand);margin:6px 0 0}.coupon-message.error-text{color:var(--danger)}.summary-line,.summary-total{display:flex;justify-content:space-between;padding:8px 0;font-size:12px}.summary-line{color:var(--muted)}.summary-line strong{color:var(--ink)}.discount{color:var(--brand)}.summary-total{border-top:1px solid var(--line);margin-top:6px;padding-top:15px;font-size:13px}.summary-total strong{font-size:20px}.summary-assurance{text-align:center;color:var(--muted);font-size:10px;margin-top:10px}.checkout-error{margin:-10px 0 18px}.loading-panel{text-align:center;padding:65px;color:var(--muted)}@media(max-width:850px){.checkout-layout{grid-template-columns:minmax(0,1fr) 310px;gap:14px}.checkout-card,.summary{padding:17px}}@media(max-width:700px){.checkout-layout{grid-template-columns:1fr}.summary{position:static;grid-row:1}.checkout-steps{justify-content:center}.checkout-steps i{width:25px}}@media(max-width:420px){.field-pair{grid-template-columns:1fr;gap:10px}.checkout-steps{gap:6px;font-size:10px}.checkout-steps i{width:15px}}
  `] })
export class CheckoutComponent implements OnInit {
  readonly settings = inject(StoreSettingsService);
  cart: Cart | null = null;
  addresses: Address[] = [];
  addressId = '';
  paymentMethod = 0;
  couponCode = '';
  discount = 0;
  couponMsg = '';
  couponError = false;
  notes = '';
  loading = true; placing = false; applyingCoupon = false; error = '';
  addingAddress = false;
  address = { fullName: '', phone: '', street: '', city: '', state: '', zipCode: '', country: '' };
  readonly fallbackImage = 'https://images.unsplash.com/photo-1490312278390-ab64016e0aa9?auto=format&fit=crop&w=200&q=80';
  constructor(private cartSvc: CartService, private addrSvc: AddressService, private orderSvc: OrderService, private couponSvc: CouponService, private router: Router) {}
  get shippingCost() { return this.cart ? this.settings.shippingFor(this.cart.subTotal) : 0; }
  get tax() { return this.settings.taxFor((this.cart?.subTotal ?? 0) - this.discount); }
  get total() { return (this.cart?.subTotal ?? 0) - this.discount + this.shippingCost + this.tax; }
  ngOnInit() {
    this.cartSvc.load().subscribe({ next: c => { this.cart = c; this.loading = false; }, error: () => { this.error = 'We couldn’t load your bag. Please try again.'; this.loading = false; } });
    this.addrSvc.getAll().subscribe({ next: a => { this.addresses = a; if (a.length) this.addressId = a.find(item => item.isDefault)?.id ?? a[0].id; else this.addingAddress = true; }, error: () => { this.addingAddress = true; } });
  }
  applyCoupon() {
    if (!this.cart || !this.couponCode.trim()) return;
    this.applyingCoupon = true; this.couponError = false; this.couponMsg = '';
    this.couponSvc.validate(this.couponCode.trim(), this.cart.subTotal).subscribe({
      next: r => { this.discount = r.valid ? r.discount : 0; this.couponError = !r.valid; this.couponMsg = r.message || (r.valid ? 'Code applied.' : 'That code could not be applied.'); this.applyingCoupon = false; },
      error: () => { this.discount = 0; this.couponError = true; this.couponMsg = 'We couldn’t check that code. Try again.'; this.applyingCoupon = false; }
    });
  }
  placeOrder() {
    if (this.placing) return;
    if (!this.cart?.items.length) { this.error = 'Your bag is empty.'; return; }
    const data: any = { paymentMethod: this.paymentMethod, notes: this.notes.trim() || undefined };
    if (this.addingAddress || !this.addresses.length) {
      const required = ['fullName', 'phone', 'street', 'city', 'state', 'zipCode', 'country'] as const;
      const missing = required.some(key => !this.address[key].trim());
      if (missing) { this.error = 'Please complete each delivery detail before placing your order.'; return; }
      data.shippingAddress = { ...this.address, isDefault: !this.addresses.length };
    } else if (this.addressId) data.shippingAddressId = this.addressId;
    if (this.couponCode.trim() && !this.couponError) data.couponCode = this.couponCode.trim();
    this.error = ''; this.placing = true;
    this.orderSvc.create(data).subscribe({
      next: o => { this.cartSvc.markOrdered(); this.router.navigate(['/orders', o.id]); },
      error: err => { this.error = err?.error?.message || 'We couldn’t place your order. Please check your bag and try again.'; this.placing = false; }
    });
  }
}
