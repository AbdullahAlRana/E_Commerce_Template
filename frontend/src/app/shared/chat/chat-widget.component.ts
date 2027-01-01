import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NavigationStart, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ChatMessage, ChatService } from '../../core/services/chat.service';
import { NotificationService } from '../../core/services/notification.service';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { IconComponent } from '../../pages/admin/ui/icon.component';
import { ChatThreadComponent } from './chat-thread.component';

const STARTERS = ['Where is my order?', 'How do returns work?', 'Help me choose'];

/** The chat button, its window, and short notices about new messages and notifications. */
@Component({
  selector: 'app-chat-widget',
  standalone: true,
  imports: [FormsModule, IconComponent, ChatThreadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-widget.component.html',
  styleUrl: './chat-widget.component.css'
})
export class ChatWidgetComponent {
  readonly chat = inject(ChatService);
  readonly notes = inject(NotificationService);
  readonly auth = inject(AuthService);
  private router = inject(Router);
  private store = inject(StoreSettingsService);
  readonly starters = STARTERS;
  readonly hours = computed(() => this.store.contact().hours);
  text = signal('');
  name = signal('');
  email = signal('');
  problem = signal('');
  private box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private launcher = viewChild<ElementRef<HTMLButtonElement>>('launcher');
  readonly online = this.chat.live.staffAvailable;
  /** Guests who write while nobody is there are asked for an address, or they would never see the answer. */
  readonly askContact = computed(() => !this.auth.user() && this.chat.loaded() && !this.chat.reached());

  constructor() {
    effect(() => { if (this.chat.open()) { const b = this.box(); if (b) setTimeout(() => b.nativeElement.focus()); } });
    // On phones the chat covers the page, so going to another page (or Back) has to uncover it.
    this.router.events.pipe(takeUntilDestroyed()).subscribe(e => {
      if (e instanceof NavigationStart && this.chat.open() && e.url.split(/[?#]/)[0] !== this.router.url.split(/[?#]/)[0] && matchMedia('(max-width: 560px)').matches) this.chat.hide();
    });
    if (new URLSearchParams(location.search).get('chat') === 'open') { this.chat.show(); void this.router.navigate([], { queryParams: { chat: null }, queryParamsHandling: 'merge', replaceUrl: true }); }
  }

  close() { this.chat.hide(); setTimeout(() => this.launcher()?.nativeElement.focus()); }
  write(v: string) { this.text.set(v); if (v.trim()) this.chat.isTyping(); }
  enter(e: Event) { const k = e as KeyboardEvent; if (k.shiftKey || k.isComposing) return; e.preventDefault(); this.send(); }
  /** Who is writing; undefined when we know already, null when an address is still needed. */
  private contact() {
    if (!this.askContact()) return undefined;
    const email = this.email().trim();
    if (email ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) : !this.online()) { this.problem.set('Add your email address, so we can reach you with the answer.'); return null; }
    return { name: this.name().trim() || undefined, email: email || undefined };
  }
  retry(m: ChatMessage) { this.problem.set(''); const contact = this.contact(); if (contact !== null) this.chat.retry(m, contact); }
  send(text = this.text()) {
    if (!text.trim()) return;
    this.problem.set('');
    const contact = this.contact();
    if (contact === null) return;
    this.chat.send(text, contact);
    this.text.set('');
    this.box()?.nativeElement.focus();
  }
  openNote(link: string) { this.notes.latest.set(null); void this.router.navigateByUrl(link); }
}
