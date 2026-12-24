import { LiveService } from '../../core/services/live.service';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { Question, QuestionService } from '../../core/services/question.service';

/** Questions shoppers asked about a product. Everyone sees answered ones; a shopper also sees their own that are waiting. */
@Component({
  selector: 'app-product-questions',
  standalone: true,
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-labelledby="questions-title">
      <div>
        <h2 id="questions-title">Questions</h2>
        <p class="lead">{{ answered().length ? 'What other shoppers wanted to know.' : 'Wondering about something? Ask and we’ll answer here and by email.' }}</p>
        @if (auth.user()) {
          <form (ngSubmit)="ask()">
            <label for="question">Your question</label>
            <textarea id="question" name="question" rows="3" maxlength="600" [ngModel]="text()" (ngModelChange)="text.set($event)" placeholder="Is it machine washable?"></textarea>
            <button type="submit" [disabled]="sending() || text().trim().length < 5">{{ sending() ? 'Sending…' : 'Ask question' }}</button>
            @if (message(); as m) { <p class="message" [class.error]="m.error" role="status">{{ m.text }}</p> }
          </form>
        } @else { <a class="signin" routerLink="/login" [queryParams]="{ returnUrl: '/products/' + slug() }">Sign in to ask a question</a> }
      </div>
      <div class="list">
        @for (q of mine(); track q.id) {
          <article class="waiting"><h3>{{ q.text }}</h3><p>Waiting for an answer. Only you can see this for now.</p></article>
        }
        @for (q of shown(); track q.id) {
          <article><h3>{{ q.text }}</h3><p>{{ q.answer }}</p><small>Asked by {{ q.userName }}</small></article>
        }
        @if (answered().length > 4) { <button type="button" class="more" (click)="all.set(!all())">{{ all() ? 'Show fewer' : 'Show all ' + answered().length + ' questions' }}</button> }
      </div>
    </section>`,
  styles: [`
    section { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr); gap: 60px; align-items: start; padding-top: 64px; }
    .lead { max-width: 40ch; margin: 12px 0 0; color: #4a524b; }
    form { max-width: 460px; margin-top: 20px; padding: 22px; border-radius: 18px; background: #eef2ea; }
    label { font-weight: 650; }
    textarea { display: block; width: 100%; margin: 10px 0 14px; padding: 13px 15px; border: 1px solid #c9d1c4; border-radius: 13px; background: #fff; color: var(--ink); resize: vertical; }
    form button, .signin { display: inline-flex; align-items: center; min-height: 48px; padding: 0 26px; border: 1px solid var(--brand-dark); border-radius: 99px; background: var(--brand-dark); color: #fff; font-weight: 650; }
    form button:disabled { opacity: .5; }
    .signin { margin-top: 20px; background: none; color: var(--brand-dark); }
    .message { margin: 14px 0 0; font-size: 14px; color: var(--brand-dark); } .message.error { color: var(--danger); }
    article { padding: 20px 0; border-bottom: 1px solid #e0e4db; } article:first-child { padding-top: 0; }
    h3 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: 0; overflow-wrap: anywhere; }
    article p { margin: 6px 0 0; line-height: 1.65; white-space: pre-line; overflow-wrap: anywhere; }
    small { display: block; margin-top: 6px; font-size: 13px; color: #5a6157; }
    .waiting p { color: #5a6157; font-size: 14px; }
    .more { min-height: 44px; margin-top: 8px; padding: 0; border: 0; background: none; color: var(--brand-dark); font-weight: 650; text-decoration: underline; text-underline-offset: 3px; }
    @media (max-width: 860px) { section { grid-template-columns: minmax(0, 1fr); gap: 26px; padding-top: 48px; } }
  `]
})
export class ProductQuestionsComponent {
  private api = inject(QuestionService);
  auth = inject(AuthService);
  readonly productId = input.required<string>();
  readonly slug = input.required<string>();
  answered = signal<Question[]>([]);
  mine = signal<Question[]>([]);
  all = signal(false);
  shown = () => this.all() ? this.answered() : this.answered().slice(0, 4);
  text = signal('');
  sending = signal(false);
  message = signal<{ text: string; error: boolean } | null>(null);

  /** Goes up when somebody answers or removes a question about this product. */
  private changed = signal(0);
  constructor() {
    const sub = inject(LiveService).feedback$.subscribe(id => { if (id === this.productId()) this.changed.update(n => n + 1); });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    effect(onCleanup => {
      const id = this.productId(); this.changed();
      const subs = [this.api.answered(id).subscribe({ next: q => this.answered.set(q), error: () => undefined })];
      if (this.auth.user()) subs.push(this.api.mineWaiting(id).subscribe({ next: q => this.mine.set(q), error: () => undefined }));
      onCleanup(() => subs.forEach(s => s.unsubscribe()));
    });
  }

  ask() {
    const text = this.text().trim();
    if (text.length < 5 || this.sending()) return;
    this.sending.set(true); this.message.set(null);
    this.api.ask(this.productId(), text).subscribe({
      next: q => { this.sending.set(false); this.text.set(''); this.mine.update(list => [q, ...list]); this.message.set({ text: 'Thanks! We’ll email you when it’s answered.', error: false }); },
      error: e => { this.sending.set(false); this.message.set({ text: e?.error?.message || 'We couldn’t send your question. Please try again.', error: true }); }
    });
  }
}
