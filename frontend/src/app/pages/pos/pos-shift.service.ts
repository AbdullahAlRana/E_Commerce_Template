import { Injectable, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { PosApi, ShiftReport, isRetryable } from './pos-api';

export interface LocalShift { id: string; registerName: string; openingFloat: number; openedAt: string; state: 'queued' | 'open'; }

const SHIFT_KEY = 'pos.shift', REGISTER_KEY = 'pos.register', ALIAS_KEY = 'pos.shiftAlias';
const read = <T>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };

/** The register's current cash-drawer shift. It can be opened offline and is sent to the store before the sales in it. */
@Injectable({ providedIn: 'root' })
export class PosShiftService {
  private api = inject(PosApi);
  readonly register = signal(localStorage.getItem(REGISTER_KEY) || 'Register 1');
  readonly current = signal<LocalShift | null>(read<LocalShift>(SHIFT_KEY));
  readonly report = signal<ShiftReport | null>(null);

  /** Offline-opened shifts that turned out to be open already: sales queued under the old ID belong to the real one. */
  resolve(id: string | null | undefined) { return id ? (read<Record<string, string>>(ALIAS_KEY) ?? {})[id] ?? id : null; }

  private set(shift: LocalShift | null, report: ShiftReport | null = null) {
    this.current.set(shift); this.report.set(report);
    if (shift) localStorage.setItem(SHIFT_KEY, JSON.stringify(shift)); else localStorage.removeItem(SHIFT_KEY);
  }
  adopt(r: ShiftReport) {
    if (r.closedAt) { this.set(null); return; }
    this.rename(r.registerName);
    this.set({ id: r.id, registerName: r.registerName, openingFloat: r.openingFloat, openedAt: r.openedAt, state: 'open' }, r);
  }
  rename(name: string) { this.register.set(name); localStorage.setItem(REGISTER_KEY, name); }

  /** Sends a shift that was opened offline. Throws while the store cannot be reached. */
  async flush() {
    const s = this.current();
    if (s?.state !== 'queued') return;
    try { this.adopt(await this.api.openShift({ id: s.id, registerName: s.registerName, openingFloat: s.openingFloat, openedAt: s.openedAt })); }
    catch (e) {
      const existing = (e as HttpErrorResponse)?.error?.details as ShiftReport | undefined;
      if (!existing?.id) throw e;
      localStorage.setItem(ALIAS_KEY, JSON.stringify({ ...read<Record<string, string>>(ALIAS_KEY), [s.id]: existing.id }));
      this.adopt(existing);
    }
  }

  /** Reads the shift from the store, which also notices one closed or opened on another device. */
  async refresh() {
    await this.flush();
    const before = this.current()?.id;
    const r = await this.api.currentShift(this.register());
    // The shift was opened or closed here while the answer was on its way, so the answer is out of date.
    if (this.current()?.id !== before) return;
    if (r) this.adopt(r); else if (this.current()?.state === 'open') this.set(null);
  }

  /** Opens a shift. Returns false when it could only be opened on this device for now. */
  async open(registerName: string, openingFloat: number, online: boolean) {
    const shift: LocalShift = { id: crypto.randomUUID(), registerName, openingFloat, openedAt: new Date().toISOString(), state: 'queued' };
    if (online) {
      try { this.adopt(await this.api.openShift(shift)); return true; }
      catch (e) { if (!isRetryable(e)) throw e; }
    }
    this.rename(registerName); this.set(shift);
    return false;
  }
  async move(id: string, type: 0 | 1, amount: number, reason: string) { this.report.set(await this.api.addMovement(this.current()!.id, { id, type, amount, reason })); }
  async close(countedCash: number, note: string) {
    const z = await this.api.closeShift(this.current()!.id, { countedCash, note: note.trim() || null });
    this.set(null);
    return z;
  }
}
