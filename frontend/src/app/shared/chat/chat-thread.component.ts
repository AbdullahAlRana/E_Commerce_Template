import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ChatMessage } from '../../core/services/chat.service';

/** The messages of a conversation, seen from one side. Keeps the newest in view unless the reader scrolled up. */
@Component({
  selector: 'app-chat-thread',
  standalone: true,
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'log', 'aria-live': 'polite', tabindex: '0', 'aria-label': 'Messages' },
  template: `
    @if (hasMore()) { <button type="button" class="more" (click)="older.emit()">Earlier messages</button> }
    <ng-content />
    @for (m of rows(); track m.clientId) {
      @if (m.day) { <p class="day">{{ m.day }}</p> }
      <div class="row" [class.mine]="m.mine" [class.follows]="m.follows">
        @if (m.topicLabel) {
          @if (link(m); as l) { <a class="topic" [routerLink]="l.path" [queryParams]="l.query">About {{ m.topicLabel }}</a> } @else { <span class="topic">About {{ m.topicLabel }}</span> }
        }
        <p class="bubble">{{ m.text }}</p>
        @if (m.state === 'failed') { <button type="button" class="failed" (click)="retry.emit(m)">{{ m.error }} <u>Try again</u></button> }
        @else if (m.last) { <small>@if (!m.mine || staff()) { {{ m.senderName }} · }{{ m.state === 'sending' ? 'Sending…' : (m.createdAt | date:'shortTime') }}@if (m.mine && seen() && m === rows().at(-1)) { · Seen }</small> }
      </div>
    }
    @if (typing()) { <div class="row"><p class="bubble dots" role="status" aria-label="Typing"><i></i><i></i><i></i></p></div> }`,
  styles: [`
    :host { display: flex; flex-direction: column; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 18px; --own: var(--brand-dark, #344a39); --other: #eef1ea; --text: #20251f; --faint: #5a6157; }
    .more { align-self: center; min-height: 40px; border: 0; background: none; color: inherit; font-size: 13px; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
    .day { align-self: center; margin: 14px 0 6px; color: var(--faint); font-size: 12px; }
    .row { display: flex; flex-direction: column; align-items: flex-start; max-width: 82%; margin-top: 12px; } .row.follows { margin-top: 3px; } .row.mine { align-self: flex-end; align-items: flex-end; }
    .bubble { margin: 0; padding: 10px 14px; border-radius: 18px 18px 18px 5px; background: var(--other); color: var(--text); font-size: 15px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; } .mine .bubble { border-radius: 18px 18px 5px 18px; background: var(--own); color: #fff; }
    small { margin: 4px 4px 0; color: var(--faint); font-size: 12px; }
    .topic { margin: 0 4px 4px; color: var(--faint); font-size: 12.5px; } a.topic { text-decoration: underline; text-underline-offset: 2px; }
    .failed { margin-top: 4px; padding: 4px; border: 0; background: none; color: #a6493f; font-size: 12.5px; text-align: end; }
    .dots { display: flex; gap: 5px; padding: 15px; } .dots i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: .35; animation: blink 1.2s infinite; } .dots i:nth-child(2) { animation-delay: .2s; } .dots i:nth-child(3) { animation-delay: .4s; }
    @keyframes blink { 30% { opacity: 1; } } @media (prefers-reduced-motion: reduce) { .dots i { animation: none; } }
  `]
})
export class ChatThreadComponent {
  readonly messages = input.required<ChatMessage[]>();
  readonly staff = input(false);
  readonly seen = input(false);
  readonly typing = input(false);
  readonly hasMore = input(false);
  readonly older = output<void>();
  readonly retry = output<ChatMessage>();
  private el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private lastId = '';
  private firstId = '';
  private height = 0;

  readonly rows = computed(() => {
    const list = this.messages();
    const day = (m: ChatMessage) => new Date(m.createdAt).toDateString();
    const joined = (a?: ChatMessage, b?: ChatMessage) => !!a && !!b && a.fromStaff === b.fromStaff && a.senderName === b.senderName && +new Date(b.createdAt) - +new Date(a.createdAt) < 5 * 60_000;
    return list.map((m, i) => ({
      ...m, mine: m.fromStaff === this.staff(), follows: joined(list[i - 1], m), last: !joined(m, list[i + 1]),
      day: i === 0 || day(list[i - 1]) !== day(m) ? (day(m) === new Date().toDateString() ? 'Today' : new Date(m.createdAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })) : ''
    }));
  });

  constructor() {
    afterRenderEffect(() => {
      const list = this.messages(); const typing = this.typing();
      const last = list.at(-1), first = list[0]?.clientId ?? '';
      const nearEnd = this.height - this.el.scrollTop - this.el.clientHeight < 120;
      if (last && last.clientId !== this.lastId) { if (!this.lastId || nearEnd || last.fromStaff === this.staff()) this.el.scrollTop = this.el.scrollHeight; }
      // Earlier messages went in above: keep looking at the same one.
      else if (this.firstId && first !== this.firstId) this.el.scrollTop += this.el.scrollHeight - this.height;
      else if (typing && nearEnd) this.el.scrollTop = this.el.scrollHeight;
      this.lastId = last?.clientId ?? ''; this.firstId = first; this.height = this.el.scrollHeight;
    });
  }

  link(m: ChatMessage): { path: string[]; query?: Record<string, string> } | null {
    if (!m.topicRef) return null;
    if (m.topicKind === 'product') return { path: ['/products', m.topicRef] };
    return this.staff() ? { path: ['/admin/orders'], query: { open: m.topicRef } } : { path: ['/account/orders', m.topicRef] };
  }
}
