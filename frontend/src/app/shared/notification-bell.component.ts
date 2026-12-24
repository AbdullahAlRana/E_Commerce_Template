import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NotificationService, UserNotification } from '../core/services/notification.service';
import { IconComponent } from '../pages/admin/ui/icon.component';
import { AgoPipe } from './ago';

const ICONS: Record<string, string> = { order: 'truck', review: 'star', question: 'chat', stock: 'box' };

/** The bell in the header, with what happened to this customer's orders and requests. */
@Component({
  selector: 'app-notification-bell',
  standalone: true,
  imports: [IconComponent, AgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="bell" (click)="toggle()" [attr.aria-label]="n.unread() ? 'Notifications, ' + n.unread() + ' new' : 'Notifications'" aria-haspopup="dialog" [attr.aria-expanded]="open()">
      <s-icon name="bell" [size]="21" />@if (n.unread()) { <span class="dot">{{ n.unread() > 9 ? '9+' : n.unread() }}</span> }
    </button>
    @if (open()) {
      <div class="panel" role="dialog" aria-label="Notifications" (keydown.escape)="close()">
        <header><strong>Notifications</strong>@if (n.unread()) { <button type="button" (click)="n.read()">Mark all as read</button> }</header>
        <ul>
          @for (i of n.items(); track i.id) {
            <li><button type="button" [class.new]="!i.isRead" (click)="go(i)"><s-icon [name]="icon(i)" [size]="18" /><span><strong>{{ i.title }}</strong><small>{{ i.body }}</small></span><time>{{ i.createdAt | ago }}</time></button></li>
          } @empty { <li class="none"><s-icon name="bell" [size]="24" /><p>Nothing yet. We’ll tell you here when an order moves or a question is answered.</p></li> }
        </ul>
      </div>
    }`,
  styles: [`
    :host { position: relative; display: block; }
    .bell { position: relative; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink); } .bell:hover { background: #eef1ea; }
    .dot { position: absolute; top: 2px; inset-inline-end: 1px; min-width: 10px; height: 17px; padding: 0 3.5px; display: grid; place-items: center; border: 2px solid var(--paper); border-radius: 99px; background: #a9432f; color: #fff; font-size: 11px; font-weight: 700; line-height: 1; box-sizing: content-box; }
    .panel { position: absolute; z-index: 50; top: calc(100% + 8px); inset-inline-end: 0; width: 370px; overflow: hidden; border: 1px solid var(--line); border-radius: 18px; background: #fff; box-shadow: 0 24px 60px rgba(20, 28, 22, .16); }
    header { display: flex; align-items: center; justify-content: space-between; min-height: 52px; padding: 0 18px; border-bottom: 1px solid var(--line); font-size: 15px; }
    header button { min-height: 40px; padding: 0; border: 0; background: none; color: var(--brand-dark); font-size: 13px; font-weight: 650; }
    ul { max-height: min(440px, 65vh); margin: 0; padding: 6px; overflow: auto; list-style: none; }
    li button { display: grid; grid-template-columns: 34px 1fr auto; gap: 10px; width: 100%; padding: 11px 12px; border: 0; border-radius: 12px; background: none; color: var(--ink); text-align: start; } li button:hover { background: #f3f5f0; } li button.new { background: #edf3ea; }
    li s-icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--accent); color: var(--brand-dark); }
    li strong { display: block; font-size: 14px; font-weight: 600; } .new strong { font-weight: 700; } small { display: block; margin-top: 1px; color: #5a6157; font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; } time { color: #5a6157; font-size: 12px; white-space: nowrap; }
    .none { padding: 34px 26px; color: #5a6157; text-align: center; font-size: 14px; } .none s-icon { margin: 0 auto 12px; width: 52px; height: 52px; } .none p { margin: 0; }
    @media (max-width: 560px) { .panel { position: fixed; top: 74px; inset-inline: 12px; width: auto; } }
  `]
})
export class NotificationBellComponent {
  readonly n = inject(NotificationService);
  private router = inject(Router);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  open = signal(false);
  icon(i: UserNotification) { return ICONS[i.kind] ?? 'bell'; }
  toggle() { this.open.update(o => !o); this.n.latest.set(null); }
  close() { this.open.set(false); this.host.nativeElement.querySelector<HTMLElement>('.bell')?.focus(); }
  go(i: UserNotification) { this.n.read(i.id); this.open.set(false); void this.router.navigateByUrl(i.link); }
  @HostListener('document:click', ['$event']) outside(e: MouseEvent) { if (this.open() && !e.composedPath().includes(this.host.nativeElement)) this.open.set(false); }
}
