import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Campaign, StudioService } from '../../../core/services/studio.service';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';
import { Tone } from '../ui/labels';
import { RichEditorComponent } from '../ui/rich-editor.component';

const STATUS: { label: string; tone: Tone }[] = [{ label: 'Draft', tone: 'neutral' }, { label: 'Scheduled', tone: 'info' }, { label: 'Sending', tone: 'warning' }, { label: 'Sent', tone: 'success' }, { label: 'Stopped', tone: 'danger' }];

/** Emails to everyone who signed up for news. */
@Component({
  selector: 'app-admin-newsletters', standalone: true, imports: [DatePipe, FormsModule, DrawerComponent, IconComponent, RichEditorComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-head"><div class="page-head-meta"><span class="count-pill">{{ readers() }} {{ readers() === 1 ? 'reader' : 'readers' }}</span></div><div class="page-actions"><button type="button" class="btn btn-primary" (click)="edit()"><s-icon name="plus" [size]="16" />Write a newsletter</button></div></section>
    <div class="card card-flush"><div class="table-wrap"><table class="table">
      <thead><tr><th>Subject</th><th>Status</th><th>When</th><th class="num">Delivered</th><th class="col-actions"></th></tr></thead>
      <tbody>@for (c of items(); track c.id) {
        <tr><td><button type="button" class="link-plain" (click)="edit(c)"><strong>{{ c.subject }}</strong></button></td>
          <td><span class="badge badge-dot" [class]="'badge badge-dot badge-' + status[c.status].tone">{{ status[c.status].label }}</span></td>
          <td>{{ (c.finishedAt || c.sendAt || c.createdAt) | date:'MMM d, y, h:mm a' }}</td>
          <td class="num">@if (c.recipients) { {{ c.sent }} of {{ c.recipients }}@if (c.failed) { <div class="sub danger">{{ c.failed }} failed</div> } } @else { — }</td>
          <td class="col-actions"><div class="row-actions">
            @if (c.status === 1 || c.status === 2) { <button type="button" class="btn btn-sm btn-ghost" (click)="stop(c)">{{ c.status === 1 ? 'Unschedule' : 'Stop' }}</button> }
            <button type="button" class="icon-btn" title="Copy" [attr.aria-label]="'Copy ' + c.subject" (click)="copy(c)"><s-icon name="copy" [size]="16" /></button>
            @if (c.status === 0) { <button type="button" class="icon-btn danger" [attr.aria-label]="'Delete ' + c.subject" (click)="remove(c)"><s-icon name="trash" [size]="16" /></button> }</div></td></tr>
      } @empty { <tr><td colspan="5"><div class="empty">@if (loading()) { <p>Loading…</p> } @else { <div class="empty-icon"><s-icon name="mail" [size]="22" /></div><h3>No newsletters yet</h3><p>Tell your readers about new arrivals, offers or opening hours.</p> }</div></td></tr> }</tbody></table></div></div>

    <studio-drawer [open]="open()" [wide]="true" eyebrow="Newsletter" [title]="subject() || 'New newsletter'" (closed)="close()">
      @if (locked()) { <h2>{{ subject() }}</h2><div class="panel" [innerHTML]="body()"></div> } @else {
        <div class="field"><label for="n-s">Subject</label><input id="n-s" class="input" maxlength="200" [ngModel]="subject()" (ngModelChange)="subject.set($event)" /></div>
        <div class="field"><label>Message</label><studio-rich-editor [value]="body()" (valueChange)="body.set($event)" placeholder="What’s new in the store?" [minHeight]="280" /><span class="field-hint">Your store’s name, address line and an unsubscribe link are added by themselves.</span></div>
        <div class="field"><label for="n-at">Send at <span class="optional">Leave empty to send now</span></label><input id="n-at" class="input" type="datetime-local" [ngModel]="at()" (ngModelChange)="at.set($event)" /></div>
      }
      <div drawer-footer class="drawer-actions"><button type="button" class="btn btn-ghost" (click)="close()">Close</button><span class="spacer"></span>
        @if (!locked()) { <button type="button" class="btn btn-ghost" (click)="test()" [disabled]="busy()">Send me a copy</button><button type="button" class="btn btn-ghost" (click)="saveDraft()" [disabled]="busy()">Save draft</button>
          <button type="button" class="btn btn-primary" (click)="send()" [disabled]="busy() || !readers()"><s-icon name="send" [size]="16" />{{ at() ? 'Schedule' : 'Send to ' + readers() }}</button> }</div>
    </studio-drawer>`
})
export class AdminNewslettersComponent implements OnInit {
  private api = inject(StudioService); private toast = inject(ToastService); private confirm = inject(ConfirmService);
  readonly status = STATUS;
  items = signal<Campaign[]>([]); readers = signal(0); loading = signal(true); busy = signal(false);
  open = signal(false); locked = signal(false); subject = signal(''); body = signal(''); at = signal('');
  private id: string | null = null; private saved = '';
  private destroy = inject(DestroyRef);
  ngOnInit() { this.load(); const t = setInterval(() => { if (this.items().some(c => c.status === 1 || c.status === 2)) this.load(); }, 5000); this.destroy.onDestroy(() => clearInterval(t)); }
  load() { this.api.campaigns().subscribe({ next: r => { this.items.set(r.items); this.readers.set(r.readers); this.loading.set(false); }, error: e => { if (this.loading()) this.toast.error(e, 'Newsletters could not be loaded.'); this.loading.set(false); } }); }
  private get now() { return JSON.stringify([this.subject(), this.body()]); }
  edit(c?: Campaign) { this.id = c?.id ?? null; this.locked.set(!!c && c.status !== 0); this.subject.set(c?.subject ?? ''); this.body.set(c?.body ?? ''); this.at.set(''); this.saved = this.now; this.open.set(true); }
  copy(c: Campaign) { this.edit(c); this.id = null; this.locked.set(false); this.saved = ''; }
  async close() { if (!this.locked() && this.now !== this.saved && !await this.confirm.ask({ title: 'Discard changes?', message: 'What you wrote since the last save is lost.', confirmLabel: 'Discard', danger: true })) return; this.open.set(false); }
  private save(then: (id: string) => void) {
    if (!this.subject().trim() || !this.body().replace(/<(?!img)[^>]+>/g, '').trim()) { this.toast.show('Write a subject and a message first.', 'error'); return; }
    this.busy.set(true);
    this.api.saveCampaign(this.id, { subject: this.subject().trim(), body: this.body() }).subscribe({ next: r => { this.id = r.id; this.saved = this.now; this.load(); then(r.id); }, error: this.fail });
  }
  private fail = (e: unknown) => { this.busy.set(false); this.toast.error(e); };
  saveDraft() { this.save(() => { this.busy.set(false); this.toast.success('Draft saved.'); }); }
  test() { this.save(id => this.api.testCampaign(id).subscribe({ next: r => { this.busy.set(false); this.toast.success(r.message); }, error: this.fail })); }
  async send() {
    const at = this.at() ? new Date(this.at()) : null;
    if (at && at.getTime() < Date.now()) { this.toast.show('Choose a time in the future, or leave it empty to send now.', 'error'); return; }
    if (!await this.confirm.ask({ title: at ? 'Schedule this newsletter?' : `Send to ${this.readers()} ${this.readers() === 1 ? 'reader' : 'readers'}?`, message: at ? `It goes out on ${at.toLocaleString()}.` : 'Sending starts right away. Emails that already left can’t be taken back.', confirmLabel: at ? 'Schedule' : 'Send now' })) return;
    this.save(id => this.api.scheduleCampaign(id, at?.toISOString() ?? null).subscribe({ next: () => { this.busy.set(false); this.open.set(false); this.toast.success(at ? 'Newsletter scheduled.' : 'Your newsletter is on its way.'); this.load(); }, error: this.fail }));
  }
  stop(c: Campaign) { this.api.cancelCampaign(c.id).subscribe({ next: () => { this.toast.success(c.status === 1 ? 'It won’t be sent.' : 'Sending stopped.'); this.load(); }, error: e => this.toast.error(e) }); }
  async remove(c: Campaign) { if (await this.confirm.ask({ title: `Delete “${c.subject}”?`, message: 'The draft is lost.', confirmLabel: 'Delete draft', danger: true })) this.api.deleteCampaign(c.id).subscribe({ next: () => this.load(), error: e => this.toast.error(e) }); }
}
