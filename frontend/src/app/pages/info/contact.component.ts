import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { ChatService } from '../../core/services/chat.service';
import { IconComponent } from '../admin/ui/icon.component';
import { SeoService } from '../../shared/seo.service';

@Component({
  selector: 'app-contact',
  standalone: true,
  imports: [IconComponent, RouterLink, BreadcrumbsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-breadcrumbs [items]="[{ label: 'Help', link: '/help/faq' }, { label: 'Contact us' }]" />
    <section class="head"><span class="eyebrow">We’re here to help</span><h1>Contact us</h1>
      <p>Questions about an order, a product or your account? Real people read every message, usually replying within one business day.</p></section>
    <div class="ways">
      <button type="button" class="way" (click)="chat.show()"><s-icon name="chat" [size]="20" /><strong>Chat</strong><small>{{ chat.live.staffAvailable() ? 'We’re online now' : 'Leave us a message' }}</small><em>The quickest way to reach us.</em></button>
      @if (contact().email) { <a class="way" [href]="'mailto:' + contact().email"><s-icon name="mail" [size]="20" /><strong>Email</strong><small>{{ contact().email }}</small><em>Best for order questions — include your order number.</em></a> }
      @if (contact().phone) { <a class="way" [href]="contact().tel"><s-icon name="clock" [size]="20" /><strong>Phone</strong><small>{{ contact().phone }}</small>@if (contact().hours) { <em>{{ contact().hours }}</em> }</a> }
      <a class="way" routerLink="/track-order"><s-icon name="truck" [size]="20" /><strong>Track an order</strong><small>With your order number and email</small><em>See where your parcel is right now.</em></a>
    </div>
    <div class="links"><a routerLink="/help/shipping">Delivery</a><a routerLink="/help/returns">Returns &amp; refunds</a><a routerLink="/help/faq">FAQs</a></div>
    <p class="addr">{{ contact().name }}@if (contact().address) { · {{ contact().address }} }</p>
  `,
  styles: [`
    .head { max-width: 620px; } .head h1 { margin: 8px 0 10px; } .head p { color: #4a524b; font-size: 16px; line-height: 1.7; }
    .ways { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 20px; margin: 28px 0; }
    .way { color: inherit; text-align: start; display: flex; flex-direction: column; gap: 4px; padding: 22px; border: 1px solid var(--line); border-radius: 14px; background: #fff; transition: border-color .15s, transform .15s, box-shadow .15s; }
    .way:hover { border-color: var(--brand); transform: translateY(-2px); box-shadow: 0 12px 30px rgba(20,28,22,.06); }
    .way s-icon { width: 40px; height: 40px; display: grid; place-items: center; margin-bottom: 8px; border-radius: 50%; background: var(--accent); color: var(--brand); font-size: 17px; }
    .way strong { color: var(--ink); font-size: 15px; } .way small { color: var(--brand-dark); font-size: 13.5px; word-break: break-word; } .way em { margin-top: 6px; color: var(--muted); font-size: 12.5px; font-style: normal; }
    .links { display: flex; flex-wrap: wrap; gap: 8px; } .links a { padding: 8px 14px; border: 1px solid var(--line); border-radius: 18px; background: #fff; font-size: 13px; } .links a:hover { border-color: var(--brand); color: var(--brand); }
    .addr { margin-top: 24px; color: var(--muted); font-size: 12.5px; }
    @media (max-width: 760px) { .ways { grid-template-columns: 1fr; } }
  `]
})
export class ContactComponent {
  readonly contact = inject(StoreSettingsService).contact;
  readonly chat = inject(ChatService);
  constructor() {
    const { email, phone } = this.contact(), ways = ['Chat with us', email && `email ${email}`, phone && `call ${phone}`].filter(Boolean);
    inject(SeoService).set({ title: 'Contact us', description: `Get help with orders, delivery and returns. ${ways.join(', ').replace(/, (?=[^,]*$)/, ' or ')}.` });
  }
}
