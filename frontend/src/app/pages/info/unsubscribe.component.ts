import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SeoService } from '../../shared/seo.service';
import { environment } from '../../../environments/environment';

/** Landing page for the one-click unsubscribe link in newsletter emails. */
@Component({
  selector: 'app-unsubscribe',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-wrap"><section class="auth-card surface">
      <span class="eyebrow">Email preferences</span>
      @if (state() === 'working') { <h1>One moment…</h1><p class="auth-intro">Updating your email preferences.</p> }
      @else { <h1>{{ state() === 'done' ? 'You’re unsubscribed.' : 'That link didn’t work.' }}</h1><p class="auth-intro">{{ message() }}</p>
        <a routerLink="/products" class="button-primary full-button">Continue shopping</a> }
    </section></div>`
})
export class UnsubscribeComponent implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  state = signal<'working' | 'done' | 'failed'>('working');
  message = signal('');
  constructor() { inject(SeoService).set({ title: 'Email preferences', noindex: true }); }
  ngOnInit() {
    const token = this.route.snapshot.queryParamMap.get('token');
    if (!token) { this.state.set('failed'); this.message.set('The link is incomplete. Open it straight from the email.'); return; }
    this.http.post<{ message: string }>(`${environment.apiUrl}/newsletter/unsubscribe`, { token }).subscribe({
      next: r => { this.state.set('done'); this.message.set(r.message); },
      error: e => { this.state.set('failed'); this.message.set(e?.error?.message || 'Please try again later.'); }
    });
  }
}
