import { Subscription } from 'rxjs';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ChatMessage, Conversation, ConversationDetail, StaffChatService, newId, putMessage } from '../../../core/services/chat.service';
import { LiveService } from '../../../core/services/live.service';
import { AgoPipe } from '../../../shared/ago';
import { ChatThreadComponent } from '../../../shared/chat/chat-thread.component';
import { ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';
import { initials, orderStatus } from '../ui/labels';

const TABS = [{ value: 'waiting', label: 'Waiting for us' }, { value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }];
const QUICK = ['Hi! Let me check that for you.', 'Could you send me your order number?', 'Is there anything else I can help with?'];

/** The shared inbox: every conversation with a shopper, updated as people write. */
@Component({
  selector: 'app-admin-messages',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, RouterLink, AgoPipe, ChatThreadComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-messages.component.html',
  styleUrl: './admin-messages.component.css'
})
export class AdminMessagesComponent implements OnInit {
  private api = inject(StaffChatService);
  private live = inject(LiveService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroy = inject(DestroyRef);
  readonly auth = inject(AuthService);
  readonly tabs = TABS;
  readonly quick = QUICK;
  readonly initials = initials;
  readonly status = orderStatus;

  tab = signal('waiting');
  search = signal('');
  list = signal<Conversation[]>([]);
  total = signal(0);
  page = signal(1);
  loading = signal(true);
  open = signal<ConversationDetail | null>(null);
  messages = signal<ChatMessage[]>([]);
  typing = signal(false);
  /** Unsent text is kept per conversation while switching between them. */
  private drafts = new Map<string, string>();
  text = signal('');
  readonly seen = computed(() => this.open()?.unreadByCustomer === 0);
  readonly mine = computed(() => this.open()?.assignedToUserId === this.auth.user()?.id);
  private box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private request = 0;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private typingTimer?: ReturnType<typeof setTimeout>;
  private lastTyping = 0;

  ngOnInit() {
    this.load();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(q => this.show(q.get('chat')));
    this.live.on(['chat'], this.destroy, () => { this.load(true); this.refreshOpen(); });
    this.live.chatPresence$.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => { this.load(true); this.refreshOpen(); });
    this.live.chatMessage$.pipe(takeUntilDestroyed(this.destroy)).subscribe(m => {
      if (m.conversationId !== this.open()?.id) return;
      this.messages.update(l => putMessage(l, m));
      if (!m.fromStaff) { this.typing.set(false); this.markRead(); }
    });
    this.live.chatTyping$.pipe(takeUntilDestroyed(this.destroy)).subscribe(id => {
      if (id !== this.open()?.id) return;
      this.typing.set(true); clearTimeout(this.typingTimer); this.typingTimer = setTimeout(() => this.typing.set(false), 4000);
    });
    const back = () => { if (!document.hidden) this.markRead(); };
    document.addEventListener('visibilitychange', back);
    this.destroy.onDestroy(() => { document.removeEventListener('visibilitychange', back); clearTimeout(this.searchTimer); clearTimeout(this.typingTimer); });
  }

  load(quiet = false) {
    const id = ++this.request;
    if (!quiet) this.loading.set(true);
    // A live refresh keeps every page that was already opened.
    const pages = quiet ? this.page() : 1;
    if (!quiet) this.page.set(1);
    this.api.list(this.search().trim() ? 'all' : this.tab(), this.search().trim(), 1).subscribe({
      next: r => {
        if (id !== this.request) return;
        this.total.set(r.totalCount); this.loading.set(false);
        this.list.update(old => pages > 1 ? [...r.items, ...old.filter(o => !r.items.some(i => i.id === o.id))].slice(0, r.totalCount) : r.items);
      },
      error: e => { if (id !== this.request) return; this.loading.set(false); if (!quiet) this.toast.error(e, 'Messages could not be loaded.'); }
    });
  }
  more() {
    this.page.update(p => p + 1);
    this.api.list(this.search().trim() ? 'all' : this.tab(), this.search().trim(), this.page()).subscribe({ next: r => this.list.update(l => [...l, ...r.items.filter(i => !l.some(x => x.id === i.id))]), error: e => this.toast.error(e) });
  }
  setTab(v: string) { this.tab.set(v); this.search.set(''); this.load(); }
  onSearch(v: string) { this.search.set(v); clearTimeout(this.searchTimer); this.searchTimer = setTimeout(() => this.load(), 300); }
  go(id: string | null) { void this.router.navigate([], { queryParams: { chat: id } }); }

  private opening?: Subscription;
  private show(id: string | null) {
    const before = this.open();
    if (before) this.drafts.set(before.id, this.text());
    this.typing.set(false);
    this.opening?.unsubscribe();
    if (!id) { this.open.set(null); return; }
    this.opening = this.api.get(id).subscribe({
      next: c => { this.open.set(c); this.messages.set(c.messages); this.text.set(this.drafts.get(id) ?? ''); this.markRead(); setTimeout(() => this.box()?.nativeElement.focus()); },
      error: e => { if (e?.status === 404) this.toast.show('That conversation is no longer here.', 'error'); else this.toast.error(e, 'That conversation could not be opened.'); this.go(null); }
    });
  }
  private refreshOpen() {
    const id = this.open()?.id; if (!id) return;
    this.api.get(id).subscribe({
      next: c => { if (this.open()?.id !== id) return; this.open.set(c); this.messages.update(old => c.messages.reduce(putMessage, old)); },
      error: e => { if (e?.status === 404) this.go(null); }
    });
  }
  private markRead() {
    const c = this.open();
    if (!c || document.hidden) return;
    this.api.read(c.id).subscribe({ error: () => undefined });
  }
  older() {
    const c = this.open(), first = this.messages()[0]; if (!c || !first) return;
    this.api.older(c.id, first.createdAt).subscribe({ next: r => { this.messages.update(l => [...r.messages, ...l]); this.open.set({ ...c, hasMore: r.hasMore }); }, error: e => this.toast.error(e) });
  }

  write(v: string) {
    this.text.set(v);
    const c = this.open();
    if (c && v.trim() && Date.now() - this.lastTyping > 2000) { this.lastTyping = Date.now(); this.live.typingTo(c.id); }
  }
  enter(e: Event) { const k = e as KeyboardEvent; if (k.shiftKey || k.isComposing) return; e.preventDefault(); this.send(); }
  insert(q: string) { this.write(this.text().trim() ? this.text().trimEnd() + ' ' + q : q); this.box()?.nativeElement.focus(); }
  send() {
    const c = this.open(), text = this.text().trim(); if (!c || !text) return;
    const id = newId();
    const m: ChatMessage = { id, clientId: id, conversationId: c.id, fromStaff: true, senderName: this.auth.user()?.firstName || 'You', text, createdAt: new Date().toISOString(), state: 'sending' };
    this.messages.update(l => [...l, m]); this.text.set(''); this.drafts.delete(c.id);
    this.deliver(m);
  }
  retry(m: ChatMessage) { this.messages.update(l => l.map(x => x.clientId === m.clientId ? { ...x, state: 'sending' } : x)); this.deliver(m); }
  private deliver(m: ChatMessage) {
    const mineOnScreen = () => this.open()?.id === m.conversationId;
    this.api.reply(m.conversationId, m.clientId, m.text).subscribe({
      next: saved => { if (mineOnScreen()) this.messages.update(l => putMessage(l, saved)); },
      error: () => {
        if (mineOnScreen()) this.messages.update(l => l.map(x => x.clientId === m.clientId ? { ...x, state: 'failed', error: 'Not sent.' } : x));
        else this.toast.show('A reply could not be sent.', 'error');
      }
    });
  }
  assign(toMe: boolean) { const c = this.open(); if (c) this.api.assign(c.id, toMe).subscribe({ next: () => this.refreshOpen(), error: e => this.toast.error(e) }); }
  close(closed: boolean) {
    const c = this.open(); if (!c) return;
    this.api.close(c.id, closed).subscribe({
      next: () => { this.toast.success(closed ? 'Conversation closed.' : 'Conversation reopened.', closed ? { label: 'Undo', run: () => this.api.close(c.id, false).subscribe() } : undefined); if (closed) this.go(null); else this.refreshOpen(); this.load(true); },
      error: e => this.toast.error(e)
    });
  }
}
