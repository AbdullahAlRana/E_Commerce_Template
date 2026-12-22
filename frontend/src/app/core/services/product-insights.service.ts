import { ApplicationRef, Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, finalize, from, fromEvent, map, merge, of, switchMap, timer } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

export interface RankedProduct { productId: string; name: string; slug: string; imageUrl?: string | null; stockQuantity: number; value: number; detail: number; }
export interface StoreInsights {
  days: number; viewersNow: number; visits: number; cartAdds: number; unitsOrdered: number;
  popularNow: RankedProduct[]; mostNoticed: RankedProduct[]; mostAdded: RankedProduct[]; mostOrdered: RankedProduct[];
}
export interface ProductInsights {
  viewersNow: number; visits24h: number; visits7d: number; visits30d: number; visitors30d: number;
  cartAdds30d: number; orders30d: number; unitsOrdered30d: number; wishlistSaves: number; daily: { date: string; visits: number }[];
}

const CHECK_IN_MS = 25_000;
const VISITOR_KEY = 'everyday.visitor';

@Injectable({ providedIn: 'root' })
export class ProductInsightsService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  /** Angular finishes taking over the server's page (clearing leftovers and its data cache) only once no timer is running, so ours wait for that. */
  private settled = inject(ApplicationRef).whenStable();
  every(ms: number) { return from(this.settled).pipe(switchMap(() => timer(0, ms))); }

  private memoryId: { id: string; day: string } | null = null;
  private url = (productId: string) => `${environment.apiUrl}/products/${productId}`;

  /** Keeps this page counted as open while subscribed, and emits how many people have it open (null when unknown). Staff only look. */
  watch(productId: string): Observable<number | null> {
    // Neither our own server nor a search engine's crawler is a shopper.
    if (typeof window === 'undefined' || /bot|crawl|spider|slurp|lighthouse/i.test(navigator.userAgent)) return of(null);
    const visitor = this.visitorId();
    const leaveUrl = `${this.url(productId)}/viewers/${visitor}/leave`;
    const staff = this.auth.isStaff;
    const leave = () => { if (!staff) navigator.sendBeacon?.(leaveUrl); };
    // Closing the tab never runs Angular's clean-up, so listen for it. pageshow covers coming back with the Back button.
    addEventListener('pagehide', leave);
    return merge(this.every(CHECK_IN_MS), fromEvent<PageTransitionEvent>(window, 'pageshow')).pipe(
      switchMap(() => (staff
        ? this.http.get<{ viewers: number }>(`${this.url(productId)}/viewers`)
        : this.http.post<{ viewers: number }>(`${this.url(productId)}/viewers/${visitor}`, null)
      ).pipe(map(r => r.viewers as number | null), catchError(() => of(null)))),
      finalize(() => { removeEventListener('pagehide', leave); leave(); })
    );
  }

  product(productId: string) { return this.http.get<ProductInsights>(`${this.url(productId)}/insights`); }
  store(days: number) { return this.http.get<StoreInsights>(`${environment.apiUrl}/dashboard/insights`, { params: { days } }); }

  /** A random id that changes every day. It tells two people apart without saying who they are. */
  private visitorId(): string {
    const day = new Date().toISOString().slice(0, 10);
    let saved = this.memoryId;
    try { saved = JSON.parse(localStorage.getItem(VISITOR_KEY) ?? 'null') ?? saved; } catch { /* storage blocked or damaged */ }
    if (saved?.day !== day || !/^[\da-f-]{36}$/i.test(saved.id)) {
      saved = { id: randomUuid(), day };
      try { localStorage.setItem(VISITOR_KEY, JSON.stringify(saved)); } catch { /* kept in memory for this page */ }
    }
    this.memoryId = saved;
    return saved.id;
  }
}

/** crypto.randomUUID needs HTTPS; this also works on a plain-HTTP test address. */
function randomUuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
