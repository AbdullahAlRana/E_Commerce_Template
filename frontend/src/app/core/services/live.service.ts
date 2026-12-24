import { ApplicationRef, DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { Observable, Subject, debounceTime, filter, firstValueFrom, merge } from 'rxjs';
import type { HubConnection } from '@microsoft/signalr';
import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService, tokenLastsFor } from './auth.service';
import type { ProductVariant } from '../models';

/** The latest price and stock of a product, sent the moment they change in the database. */
export interface ProductNews { id: string; gone: boolean; name?: string; price: number; discountPrice?: number | null; stockQuantity: number; variants?: { id: string; stockQuantity: number; priceExtra: number }[]; }
export interface LiveOrder { id: string; orderNumber?: string; status?: number; isNew: boolean; }
export interface LiveNotification { title: string; body: string; link: string; kind: string; }
export interface LiveChatMessage {
  id: string; conversationId: string; clientId: string; fromStaff: boolean; senderName: string; text: string;
  topicKind?: string; topicLabel?: string; topicRef?: string; createdAt: string;
}
/** What changed for staff ("orders", "products", "chat", …) or for everyone ("catalog", "settings"). */
export type Topic = 'orders' | 'returns' | 'products' | 'questions' | 'reviews' | 'stockAlerts' | 'coupons' | 'deliveries' | 'chat' | 'catalog' | 'settings';

/**
 * One live connection per tab, shared by every page. It starts after the page has settled, comes back by itself after
 * a dropped network, and then asks pages to read their data again because news may have been missed.
 */
@Injectable({ providedIn: 'root' })
export class LiveService {
  private auth = inject(AuthService);
  private zone = inject(NgZone);
  private app = inject(ApplicationRef);
  private hub: HubConnection | null = null;
  private wanted = false;
  private attempt = 0;
  /** The server closed the connection. The account or what it may do can have changed, so ask before coming back. */
  private askAgain = false;
  private retry?: ReturnType<typeof setTimeout>;
  private run = 0;

  readonly connected = signal(false);
  readonly staffAvailable = signal(false);
  /** Newest price and stock by product id. Whoever shows a product passes it through current(). */
  private readonly news = signal<ReadonlyMap<string, ProductNews>>(new Map());

  readonly products$ = new Subject<ProductNews[]>();
  readonly changed$ = new Subject<Topic>();
  readonly resync$ = new Subject<void>();
  readonly order$ = new Subject<LiveOrder>();
  readonly newOrder$ = new Subject<{ id: string; orderNumber: string; total: number }>();
  readonly notifications$ = new Subject<LiveNotification[]>();
  readonly viewers$ = new Subject<{ productId: string; viewers: number }>();
  readonly feedback$ = new Subject<string>();
  readonly chatMessage$ = new Subject<LiveChatMessage>();
  readonly chatState$ = new Subject<{ isClosed: boolean; unread: number; seenByStaff: boolean }>();
  readonly chatTyping$ = new Subject<string | null>();
  readonly staffTyping$ = new Subject<void>();
  readonly chatPresence$ = new Subject<void>();

  /**
   * When the page has taken over from the server's HTML. Pages with a repeating timer (dashboard, register) never count
   * as settled, so stop waiting after three seconds.
   */
  readonly settled: Promise<unknown> = typeof window === 'undefined' ? new Promise(() => undefined)
    : Promise.race([this.app.whenStable(), new Promise(done => this.zone.runOutsideAngular(() => setTimeout(done, 3000)))]);

  private guestKey: string | null = null;
  private productId: string | null = null;
  private available = false;

  constructor() {
    if (typeof window === 'undefined' || /bot|crawl|spider|slurp|lighthouse/i.test(navigator.userAgent)) return;
    this.wanted = true;
    // A guest's chat secret belongs to the guest, not to the account that follows.
    this.auth.authenticated$.subscribe(() => { this.guestKey = null; this.restart(); });
    this.auth.signedOut$.subscribe(() => { this.guestKey = null; this.restart(); });
    addEventListener('online', () => { if (!this.connected()) this.restart(); });
    void this.settled.then(() => { if (!this.run) void this.start(); });
  }

  /** The product with its newest price and stock. Use inside a computed or template so that it updates by itself. */
  current<T extends { id: string; price: number; discountPrice?: number; effectivePrice: number; stockQuantity: number; variants?: ProductVariant[] }>(p: T): T {
    const n = this.news().get(p.id);
    if (!n) return p;
    if (n.gone) return p.stockQuantity === 0 ? p : { ...p, stockQuantity: 0, variants: p.variants?.map(v => ({ ...v, stockQuantity: 0 })) };
    const now = new Map((n.variants ?? []).map(v => [v.id, v]));
    const variants = p.variants?.length && now.size ? p.variants.map(v => { const x = now.get(v.id); return { ...v, stockQuantity: x?.stockQuantity ?? 0, priceExtra: x?.priceExtra ?? v.priceExtra }; }) : p.variants;
    return { ...p, price: n.price, discountPrice: n.discountPrice ?? undefined, effectivePrice: n.discountPrice ?? n.price, stockQuantity: n.stockQuantity, variants };
  }

  /** Runs `reload` shortly after one of these topics changed, and after a lost connection came back. */
  on(topics: Topic[], destroy: DestroyRef, reload: () => void) {
    const sub = merge(this.changed$.pipe(filter(t => topics.includes(t))), this.resync$ as Observable<unknown>).pipe(debounceTime(250)).subscribe(() => reload());
    destroy.onDestroy(() => sub.unsubscribe());
  }

  joinChat(key: string) { if (this.guestKey === key) return; this.guestKey = key; this.send('JoinChat', key); }
  watchProduct(id: string | null) { this.productId = id; this.send('WatchProduct', id); }
  setAvailable(on: boolean) { this.available = on; this.send('SetAvailable', on); }
  typing() { this.send('Typing'); }
  typingTo(conversationId: string) { this.send('TypingTo', conversationId); }

  private send(method: string, ...args: unknown[]) { if (this.connected()) this.hub?.invoke(method, ...args).catch(() => undefined); }

  private restart() {
    if (!this.auth.isLoggedIn) this.available = false;
    this.attempt = 0;
    void this.start();
  }

  private async start() {
    if (!this.wanted) return;
    const run = ++this.run;
    clearTimeout(this.retry);
    const old = this.hub; this.hub = null;
    const before = this.attempt > 0 || !!old;
    if (old) await old.stop().catch(() => undefined);
    // Outside the zone: its keep-alive timers must not make Angular re-check the page.
    await this.zone.runOutsideAngular(async () => {
      try {
        const { HubConnectionBuilder, LogLevel } = await import('@microsoft/signalr');
        if (run !== this.run) return;
        const hub = new HubConnectionBuilder().withUrl(environment.apiUrl + '/live', { accessTokenFactory: () => this.token() }).configureLogging(LogLevel.None).build();
        this.listen(hub);
        hub.onclose(() => { if (run === this.run) { this.zone.run(() => this.connected.set(false)); this.askAgain = true; this.later(); } });
        this.hub = hub;
        await hub.start();
        if (run !== this.run) { void hub.stop(); return; }
        this.attempt = 0;
        if (this.guestKey) await hub.invoke('JoinChat', this.guestKey);
        if (this.productId) await hub.invoke('WatchProduct', this.productId);
        if (this.available && this.auth.isStaff) await hub.invoke('SetAvailable', true);
        const staff = await hub.invoke<boolean>('IsStaffAvailable');
        this.zone.run(() => {
          this.connected.set(true); this.staffAvailable.set(staff);
          if (before) { this.news.set(new Map()); this.resync$.next(); }
        });
      } catch { if (run === this.run) this.later(); }
    });
  }

  /** 1, 2, 4 … 30 seconds, spread out so that a restarted server isn't met by everyone at once. */
  private later() {
    this.attempt++;
    clearTimeout(this.retry);
    this.zone.runOutsideAngular(() => this.retry = setTimeout(() => void this.start(), Math.min(30_000, 500 * 2 ** this.attempt) * (.5 + Math.random())));
  }

  /** A signed-in tab that slept past its token gets a new one first; without that it would connect as a guest. */
  private async token(): Promise<string> {
    const t = this.auth.accessToken;
    if (!t) return '';
    try {
      if (!this.askAgain && tokenLastsFor(t) > 60_000) return t;
      const fresh = (await firstValueFrom(this.auth.refresh())).accessToken;
      this.askAgain = false;
      return fresh;
    } catch (e) {
      if (!(e instanceof HttpErrorResponse) || e.status !== 401) return t;
      this.askAgain = false;
      this.zone.run(() => this.auth.expire());
      return '';
    }
  }

  private listen(hub: HubConnection) {
    const on = <T extends unknown[]>(name: string, fn: (...args: T) => void) => hub.on(name, (...args) => this.zone.run(() => fn(...args as T)));
    on<[ProductNews[]]>('products', list => { this.news.update(m => { const next = new Map(m); for (const n of list) next.set(n.id, n); return next; }); this.products$.next(list); });
    on<[Topic]>('changed', t => this.changed$.next(t));
    // Everybody hears this at the same moment, so spread the reloads.
    on('resync', () => setTimeout(() => { this.news.set(new Map()); this.resync$.next(); }, Math.random() * 3000));
    on<[LiveOrder]>('order', o => this.order$.next(o));
    on<[{ id: string; orderNumber: string; total: number }]>('newOrder', o => this.newOrder$.next(o));
    on<[LiveNotification[]]>('notifications', n => this.notifications$.next(n));
    on<[string, number]>('viewers', (productId, viewers) => this.viewers$.next({ productId, viewers }));
    on<[string]>('feedback', id => this.feedback$.next(id));
    on<[LiveChatMessage]>('chatMessage', m => this.chatMessage$.next(m));
    on<[{ isClosed: boolean; unread: number; seenByStaff: boolean }]>('chatState', s => this.chatState$.next(s));
    on<[string | null]>('chatTyping', id => this.chatTyping$.next(id));
    on('staffTyping', () => this.staffTyping$.next());
    on('chatPresence', () => this.chatPresence$.next());
    on<[boolean]>('staffAvailable', v => this.staffAvailable.set(v));
  }
}
