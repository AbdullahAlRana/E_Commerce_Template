import { LiveService } from '../../../core/services/live.service';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal, DestroyRef } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { QuestionService, StaffQuestion, StockDemand } from '../../../core/services/question.service';
import { ReviewService, StaffReview } from '../../../core/services/review.service';
import { StudioEvents } from '../studio-events';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';
import { PaginationComponent } from '../ui/pagination.component';

type Tab = 'waiting' | 'answered' | 'reviews' | 'restock';
const TABS: { value: Tab; label: string }[] = [{ value: 'waiting', label: 'Questions to answer' }, { value: 'answered', label: 'Answered' }, { value: 'reviews', label: 'Reviews' }, { value: 'restock', label: 'Waiting for restock' }];

/** What shoppers say and ask: questions, reviews, and who is waiting for sold-out products. */
@Component({
  selector: 'app-admin-feedback',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, IconComponent, DrawerComponent, PaginationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-feedback.component.html'
})
export class AdminFeedbackComponent implements OnInit {
  private api = inject(QuestionService);
  private reviewApi = inject(ReviewService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private events = inject(StudioEvents);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  auth = inject(AuthService);

  readonly tabs = TABS;
  tab = signal<Tab>('waiting');
  loading = signal(true);
  page = signal(1); pageSize = signal(20); total = signal(0);
  questions = signal<StaffQuestion[]>([]);
  reviews = signal<StaffReview[]>([]);
  demand = signal<StockDemand[]>([]);
  rating = signal<number | null>(null);
  search = signal('');
  private timer?: ReturnType<typeof setTimeout>;
  private request = 0;

  open = signal<StaffQuestion | null>(null);
  answer = signal('');
  saving = signal(false);

  constructor() { inject(LiveService).on(['questions', 'reviews', 'stockAlerts'], inject(DestroyRef), () => this.load()); }
  ngOnInit() {
    this.route.queryParamMap.subscribe(q => {
      this.tab.set(TABS.find(t => t.value === q.get('tab'))?.value ?? 'waiting');
      this.page.set(1); this.load();
    });
  }
  go(tab: Tab) { this.router.navigate([], { queryParams: { tab: tab === 'waiting' ? null : tab } }); }

  load() {
    const id = ++this.request, tab = this.tab();
    const fail = (e: unknown) => { if (id === this.request) { this.loading.set(false); this.toast.error(e, 'This list could not be loaded.'); } };
    const show = (apply: () => void) => { if (id === this.request) { apply(); this.loading.set(false); } };
    this.loading.set(true);
    if (tab === 'restock') this.api.demand().subscribe({ next: d => show(() => { this.demand.set(d); this.total.set(d.length); }), error: fail });
    else if (tab === 'reviews') this.reviewApi.all(this.page(), this.pageSize(), this.rating(), this.search()).subscribe({ next: r => show(() => { this.reviews.set(r.items); this.total.set(r.totalCount); }), error: fail });
    else this.api.all(this.page(), this.pageSize(), tab === 'answered').subscribe({ next: r => show(() => { this.questions.set(r.items); this.total.set(r.totalCount); }), error: fail });
  }
  onSearch(v: string) { this.search.set(v); clearTimeout(this.timer); this.timer = setTimeout(() => { this.page.set(1); this.load(); }, 300); }
  filterRating(v: number | null) { this.rating.set(v); this.page.set(1); this.load(); }
  stars(n: number) { return '★'.repeat(n) + '☆'.repeat(5 - n); }

  openQuestion(q: StaffQuestion) { this.open.set(q); this.answer.set(q.answer ?? ''); }
  async close() {
    const q = this.open();
    if (q && this.answer().trim() !== (q.answer ?? '') && !await this.confirm.ask({ title: 'Discard this answer?', message: 'What you wrote hasn’t been published.', confirmLabel: 'Discard', danger: true })) return;
    this.open.set(null);
  }
  save() {
    const q = this.open(), text = this.answer().trim();
    if (!q || !text) return;
    this.saving.set(true);
    this.api.answer(q.id, text).subscribe({
      next: () => { this.saving.set(false); this.open.set(null); this.toast.success(q.answer ? 'Answer updated.' : 'Answer published and emailed to the shopper.'); this.changed(); },
      error: e => { this.saving.set(false); this.toast.error(e, 'The answer could not be saved.'); }
    });
  }
  async removeQuestion(q: StaffQuestion) {
    if (!await this.confirm.ask({ title: 'Delete this question?', message: q.answer ? 'It disappears from the product page.' : 'The shopper won’t get an answer.', confirmLabel: 'Delete question', danger: true })) return;
    this.api.delete(q.id).subscribe({ next: () => { this.open.set(null); this.toast.success('Question deleted.'); this.changed(); }, error: e => this.toast.error(e, 'The question could not be deleted.') });
  }
  async removeReview(r: StaffReview) {
    if (!await this.confirm.ask({ title: `Delete ${r.userName}’s review?`, message: `It disappears from ${r.productName} and no longer counts towards its rating.`, confirmLabel: 'Delete review', danger: true })) return;
    this.reviewApi.delete(r.id).subscribe({ next: () => { this.toast.success('Review deleted.'); this.changed(); }, error: e => this.toast.error(e, 'The review could not be deleted.') });
  }
  private changed() {
    // Removing the last row of a page would otherwise leave an empty page.
    const rows = this.tab() === 'reviews' ? this.reviews().length : this.questions().length;
    if (rows === 1 && this.page() > 1) this.page.update(p => p - 1);
    this.load(); this.events.questionsChanged.next();
  }
}
