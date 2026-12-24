import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { PagedResult } from '../models';
import { AuthService } from './auth.service';
import { LiveChatMessage, LiveService } from './live.service';

export interface ChatMessage extends LiveChatMessage { state?: 'sending' | 'failed'; error?: string; }
export interface ChatTopic { productId?: string; orderId?: string; label: string; }
interface MyChat { id: string; isClosed: boolean; unread: number; seenByStaff: boolean; messages: ChatMessage[]; hasMore: boolean; }
export interface Conversation {
  id: string; userId?: string; isGuest: boolean; customerName: string; customerEmail?: string; isClosed: boolean; assignedToUserId?: string; assignedToName?: string;
  lastMessageAt: string; lastMessagePreview: string; lastMessageFromStaff: boolean; unreadByStaff: number; unreadByCustomer: number; isOnline: boolean; createdAt: string;
}
export interface ConversationDetail extends Conversation { messages: ChatMessage[]; hasMore: boolean; recentOrders: { id: string; orderNumber: string; status: number; total: number; createdAt: string }[]; }

const KEY = 'everyday.chat';
export const newId = () => {
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
/** Adds a message, or replaces the copy we already show of it. */
export function putMessage(list: ChatMessage[], m: ChatMessage): ChatMessage[] {
  const i = list.findIndex(x => x.id === m.id || x.clientId === m.clientId);
  return (i < 0 ? [...list, m] : list.map((x, n) => n === i ? m : x)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** The shopper's side of the chat. Works signed in or as a guest, who is recognised by a secret kept in this browser. */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  readonly live = inject(LiveService);
  private base = `${environment.apiUrl}/chat`;
  private memoryKey: string | null = null;

  readonly open = signal(false);
  readonly messages = signal<ChatMessage[]>([]);
  readonly hasMore = signal(false);
  readonly unread = signal(0);
  readonly seen = signal(false);
  readonly typing = signal(false);
  readonly loaded = signal(false);
  /** A reply that arrived while the window was closed. */
  readonly preview = signal<ChatMessage | null>(null);
  /** The product or order on screen, offered as the subject of the next message. */
  readonly topic = signal<ChatTopic | null>(null);
  readonly started = computed(() => this.messages().length > 0);
  /** At least one message has reached the store, with the contact details that came with it. */
  readonly reached = computed(() => this.messages().some(m => !m.state));
  /** What goes along with a message that isn't saved yet: its subject and who wrote it. */
  private extras = new Map<string, object>();
  private typingTimer?: ReturnType<typeof setTimeout>;
  private lastTyping = 0;

  constructor() {
    if (typeof window === 'undefined') return;
    const fresh = () => { this.reset(); this.load(); };
    this.auth.authenticated$.subscribe(fresh);
    this.auth.signedOut$.subscribe(() => { this.reset(); this.open.set(false); });
    this.live.resync$.subscribe(() => this.load());
    this.live.chatMessage$.subscribe(m => this.receive(m));
    this.live.chatState$.subscribe(s => { if (this.auth.isStaff) return; this.seen.set(s.seenByStaff); this.unread.set(this.reading() ? 0 : s.unread); });
    this.live.staffTyping$.subscribe(() => { this.typing.set(true); clearTimeout(this.typingTimer); this.typingTimer = setTimeout(() => this.typing.set(false), 4000); });
    document.addEventListener('visibilitychange', () => { if (this.reading()) this.markRead(); });
    void this.live.settled.then(() => this.load());
  }

  /** Header for guests; empty for a browser that never wrote. */
  private headers(create = false): Record<string, string> { const k = this.key(create); return k ? { 'X-Chat-Key': k } : {}; }
  private key(create: boolean): string | null {
    let k = this.memoryKey;
    try { k = localStorage.getItem(KEY) ?? k; } catch { /* storage blocked: the chat lasts as long as this page */ }
    if (!k && create && !this.auth.isLoggedIn) {
      k = (newId() + newId()).replaceAll('-', '').slice(0, 64);
      try { localStorage.setItem(KEY, k); } catch { /* kept in memory */ }
    }
    this.memoryKey = k;
    if (k && !this.auth.isLoggedIn) this.live.joinChat(k);
    return k;
  }
  private forgetKey() { this.memoryKey = null; try { localStorage.removeItem(KEY); } catch { /* storage blocked */ } }
  private reset() { this.messages.set([]); this.unread.set(0); this.preview.set(null); this.hasMore.set(false); this.loaded.set(false); }
  private reading() { return this.open() && !document.hidden; }

  load() {
    if (this.auth.isStaff) return;
    const headers = this.headers();
    if (!this.auth.isLoggedIn && !headers['X-Chat-Key']) { this.loaded.set(true); return; }
    this.http.get<{ staffAvailable: boolean; chat: MyChat | null }>(this.base, { headers }).subscribe({
      next: r => {
        // The account now owns what this browser wrote as a guest.
        if (this.auth.isLoggedIn) this.forgetKey();
        this.live.staffAvailable.set(r.staffAvailable); this.loaded.set(true);
        if (!r.chat) return;
        const pending = this.messages().filter(m => m.state);
        this.messages.set(pending.reduce((list, m) => list.some(x => x.clientId === m.clientId) ? list : [...list, m], r.chat.messages));
        this.hasMore.set(r.chat.hasMore); this.seen.set(r.chat.seenByStaff); this.unread.set(r.chat.unread);
        if (this.reading()) this.markRead();
      },
      error: () => this.loaded.set(true)
    });
  }
  older() {
    const first = this.messages()[0]; if (!first) return;
    this.http.get<{ messages: ChatMessage[]; hasMore: boolean }>(`${this.base}/messages`, { headers: this.headers(), params: { before: first.createdAt } })
      .subscribe({ next: r => { this.messages.update(l => [...r.messages, ...l]); this.hasMore.set(r.hasMore); }, error: () => undefined });
  }

  show(topic?: ChatTopic) { if (topic) this.topic.set(topic); this.open.set(true); this.preview.set(null); this.markRead(); }
  hide() { this.open.set(false); }
  markRead() {
    if (!this.unread()) return;
    this.unread.set(0);
    this.http.post(`${this.base}/read`, null, { headers: this.headers() }).subscribe({ error: () => undefined });
  }

  send(text: string, contact?: { name?: string; email?: string }) {
    const topic = this.topic(); this.topic.set(null);
    const m: ChatMessage = {
      id: '', clientId: newId(), conversationId: '', fromStaff: false, senderName: '', text: text.trim(), createdAt: new Date().toISOString(), state: 'sending',
      topicKind: topic ? (topic.orderId ? 'order' : 'product') : undefined, topicLabel: topic?.label
    };
    m.id = m.clientId;
    this.messages.update(l => [...l, m]); this.seen.set(false);
    this.extras.set(m.clientId, { ...contact, productId: topic?.productId, orderId: topic?.orderId });
    this.deliver(m);
  }
  retry(m: ChatMessage, contact?: { name?: string; email?: string }) {
    this.messages.update(l => l.map(x => x === m ? { ...m, state: 'sending' } : x));
    this.extras.set(m.clientId, { ...this.extras.get(m.clientId), ...contact });
    this.deliver(m);
  }
  private deliver(m: ChatMessage) {
    this.http.post<ChatMessage>(`${this.base}/messages`, { clientId: m.clientId, text: m.text, ...this.extras.get(m.clientId) }, { headers: this.headers(true) }).subscribe({
      next: saved => { this.extras.delete(m.clientId); this.messages.update(l => putMessage(l, saved)); },
      error: (e: HttpErrorResponse) => this.messages.update(l => l.map(x => x.clientId === m.clientId ? { ...x, state: 'failed', error: e.status === 429 ? 'You’re sending very fast. Wait a moment, then try again.' : e.status === 400 ? 'This couldn’t be sent. Check your email address and try again.' : 'Not sent. Check your connection.' } : x))
    });
  }
  /** Tells staff somebody is writing, at most every two seconds. */
  isTyping() { if (this.started() && Date.now() - this.lastTyping > 2000) { this.lastTyping = Date.now(); this.live.typing(); } }

  private receive(m: ChatMessage) {
    if (this.auth.isStaff) return; // staff read theirs in the Studio
    this.messages.update(l => putMessage(l, m));
    if (!m.fromStaff) return;
    this.typing.set(false);
    if (this.reading()) { this.unread.set(1); this.markRead(); return; }
    this.unread.update(n => n + 1); this.preview.set(m);
    // The tab's name tells people who are looking at something else.
    if (document.hidden) {
      const title = document.title;
      if (!title.startsWith('(')) {
        document.title = `(1) New message · ${title}`;
        document.addEventListener('visibilitychange', () => { document.title = title; }, { once: true });
      }
    }
  }
}

/** The staff side: every conversation. */
@Injectable({ providedIn: 'root' })
export class StaffChatService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/chat/conversations`;
  list(filter: string, search: string, page = 1) { return this.http.get<PagedResult<Conversation>>(this.base, { params: { filter, search, page, pageSize: 30 } }); }
  get(id: string) { return this.http.get<ConversationDetail>(`${this.base}/${id}`); }
  older(id: string, before: string) { return this.http.get<{ messages: ChatMessage[]; hasMore: boolean }>(`${this.base}/${id}/messages`, { params: { before } }); }
  reply(id: string, clientId: string, text: string) { return this.http.post<ChatMessage>(`${this.base}/${id}/messages`, { clientId, text }); }
  read(id: string) { return this.http.post<void>(`${this.base}/${id}/read`, null); }
  assign(id: string, toMe: boolean) { return this.http.put<void>(`${this.base}/${id}/assigned`, { toMe }); }
  close(id: string, closed: boolean) { return this.http.put<void>(`${this.base}/${id}/closed`, { closed }); }
  waitingCount() { return this.http.get<{ count: number }>(`${environment.apiUrl}/chat/waiting-count`); }
}
