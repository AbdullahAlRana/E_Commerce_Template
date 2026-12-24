import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';
import { LiveNotification, LiveService } from './live.service';

export interface UserNotification { id: string; kind: string; title: string; body: string; link: string; isRead: boolean; createdAt: string; }

/** A signed-in customer's notifications: order progress, answers, restocks and review reminders. */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private base = `${environment.apiUrl}/notifications`;
  readonly items = signal<UserNotification[]>([]);
  readonly unread = signal(0);
  /** Just arrived; shown for a few seconds on whatever page is open. */
  readonly latest = signal<LiveNotification | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    if (typeof window === 'undefined') return;
    const live = inject(LiveService);
    this.auth.authenticated$.subscribe(() => this.load());
    this.auth.signedOut$.subscribe(() => { this.items.set([]); this.unread.set(0); this.latest.set(null); });
    live.resync$.subscribe(() => this.load());
    live.notifications$.subscribe(list => {
      this.load();
      const last = list.at(-1); if (!last) return;
      this.latest.set(last); clearTimeout(this.timer); this.timer = setTimeout(() => this.latest.set(null), 9000);
    });
    void live.settled.then(() => this.load());
  }
  load() {
    if (!this.auth.isLoggedIn) return;
    this.http.get<{ items: UserNotification[]; unread: number }>(this.base).subscribe({ next: r => { this.items.set(r.items); this.unread.set(r.unread); }, error: () => undefined });
  }
  /** One, or all of them without an id. */
  read(id?: string) {
    if (id && this.items().find(n => n.id === id)?.isRead !== false) return;
    if (!id && !this.unread()) return;
    this.items.update(l => l.map(n => !id || n.id === id ? { ...n, isRead: true } : n)); this.unread.update(n => id ? Math.max(0, n - 1) : 0);
    this.http.post(`${this.base}/read`, null, { params: id ? { id } : {} }).subscribe({ error: () => this.load() });
  }
}
