import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/t.pipe';
import { IconComponent } from '../admin/ui/icon.component';
import { PosApi, ShiftReport, ShiftSummary, errorText, round } from './pos-api';
import { PosDialogDirective } from './pos-dialog.directive';
import { PosPrinter } from './pos-printer';
import { PosShiftService } from './pos-shift.service';

type View = 'main' | 'move' | 'close' | 'past' | 'report';

/** Opens and closes the cash drawer, records cash in and out, and shows X and Z reports. */
@Component({
  selector: 'pos-shift-panel', standalone: true,
  imports: [CurrencyPipe, DatePipe, NgTemplateOutlet, FormsModule, TranslatePipe, IconComponent, PosDialogDirective],
  styleUrl: './pos-shared.css', changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pos-shift-panel.component.html'
})
export class PosShiftPanelComponent implements OnInit {
  private api = inject(PosApi);
  private i18n = inject(I18nService);
  readonly printer = inject(PosPrinter);
  readonly shift = inject(PosShiftService);

  currency = input.required<string>(); online = input(true); pending = input(0); /** Sales the store refused; they are missing from this shift's totals. */ review = input(0);
  closed = output<void>(); notify = output<{ kind: 'ok' | 'warn' | 'error'; text: string }>();

  view = signal<View>('main');
  busy = signal(false); error = signal('');
  register = signal(this.shift.register()); opening = signal<number | null>(null);
  existing = signal<ShiftReport | null>(null);
  moveType = signal<0 | 1>(1); amount = signal<number | null>(null); reason = signal(''); private moveId = '';
  counted = signal<number | null>(null); note = signal('');
  past = signal<ShiftSummary[]>([]); shown = signal<ShiftReport | null>(null);

  variance = computed(() => round((this.counted() ?? 0) - (this.shift.report()?.expectedCash ?? 0)));

  ngOnInit() { if (this.shift.current() && this.online()) void this.read(() => this.shift.refresh()); }

  go(v: View) {
    this.error.set(''); this.view.set(v);
    if (v === 'move') { this.moveId = crypto.randomUUID(); this.amount.set(null); this.reason.set(''); }
    if (v === 'close') { this.counted.set(null); this.note.set(''); void this.read(() => this.shift.refresh()); }
    if (v === 'past') void this.read(async () => { this.past.set((await this.api.shifts(1)).items); });
  }
  num(v: unknown) { return v === '' || v == null || Number.isNaN(Number(v)) || Number(v) < 0 ? null : Number(v); }

  private last: Promise<unknown> = Promise.resolve();
  /** Loading waits for whatever is running; only a second press of a button is ignored. */
  private async read(work: () => Promise<unknown>) { while (this.busy()) await this.last; await this.run(work); }
  private run(work: () => Promise<unknown>): Promise<boolean> {
    if (this.busy()) return Promise.resolve(false);
    const now = this.perform(work); this.last = now;
    return now;
  }
  private async perform(work: () => Promise<unknown>) {
    this.busy.set(true); this.error.set('');
    try { await work(); return true; }
    catch (e) { this.error.set(errorText(e, this.i18n.t('pos.requestFailed'))); return false; }
    finally { this.busy.set(false); }
  }

  open() {
    const name = this.register().trim();
    if (!name) return;
    this.existing.set(null);
    void this.run(async () => {
      try {
        const saved = await this.shift.open(name, round(this.opening() ?? 0), this.online());
        this.notify.emit({ kind: saved ? 'ok' : 'warn', text: this.i18n.t(saved ? 'pos.shift.openedToast' : 'pos.shift.openedOffline', { name }) });
        this.closed.emit();
      } catch (e) {
        const other = (e as HttpErrorResponse)?.error?.details as ShiftReport | undefined;
        if (other?.id) this.existing.set(other);
        throw e;
      }
    });
  }
  join(r: ShiftReport) { this.shift.adopt(r); this.closed.emit(); }

  async move() {
    const amount = this.amount();
    if (!amount || this.reason().trim().length < 2) return;
    if (await this.run(() => this.shift.move(this.moveId, this.moveType(), round(amount), this.reason().trim()))) this.go('main');
  }
  async close() {
    const counted = this.counted();
    if (counted == null || this.pending()) return;
    await this.run(async () => { this.shown.set(await this.shift.close(round(counted), this.note())); this.view.set('report'); });
  }
  show(id: string) { void this.run(async () => { this.shown.set(await this.api.shift(id)); this.view.set('report'); }); }
}
