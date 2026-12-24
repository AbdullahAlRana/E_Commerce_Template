import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DeliveryZone, StudioService } from '../../../core/services/studio.service';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';

/** What delivery costs and how long it takes, by city or region. */
@Component({
  selector: 'studio-delivery-zones', standalone: true, imports: [CurrencyPipe, FormsModule, DrawerComponent, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card card-flush" style="margin-bottom:var(--s-gap)">
      <div class="card-head padded"><div><h3>Delivery areas</h3><p class="muted">{{ zones().length ? 'Addresses outside these areas pay the price from Settings.' : 'Without areas, everyone pays the price from Settings.' }}</p></div><button type="button" class="btn btn-ghost" (click)="edit()"><s-icon name="plus" [size]="16" />Add area</button></div>
      @if (zones().length) { <div class="table-wrap"><table class="table"><thead><tr><th>Area</th><th>Cities and regions</th><th class="num">Price</th><th>Takes</th><th>Status</th><th class="col-actions"></th></tr></thead><tbody>
        @for (z of zones(); track z.id) { <tr [class.is-dim]="!z.isActive"><td><button type="button" class="link-plain" (click)="edit(z)"><strong>{{ z.name }}</strong></button></td><td class="muted">{{ z.areas.length > 90 ? z.areas.slice(0, 90) + '…' : z.areas }}</td><td class="num">{{ z.fee ? (z.fee | currency) : 'Free' }}@if (z.freeAbove !== null && z.freeAbove !== undefined) { <div class="sub">Free above {{ z.freeAbove | currency }}</div> }</td><td>{{ z.minDays === z.maxDays ? z.minDays : z.minDays + '–' + z.maxDays }} {{ z.maxDays === 1 ? 'day' : 'days' }}</td><td><span class="badge" [class.badge-success]="z.isActive" [class.badge-neutral]="!z.isActive">{{ z.isActive ? 'On' : 'Off' }}</span></td>
          <td class="col-actions"><div class="row-actions"><button type="button" class="icon-btn" [attr.aria-label]="'Edit ' + z.name" (click)="edit(z)"><s-icon name="edit" [size]="16" /></button><button type="button" class="icon-btn danger" [attr.aria-label]="'Delete ' + z.name" (click)="remove(z)"><s-icon name="trash" [size]="16" /></button></div></td></tr> }</tbody></table></div> }
    </section>
    <studio-drawer [open]="!!form()" eyebrow="Delivery area" [title]="form()?.name || 'New area'" (closed)="form.set(null)">
      @if (form(); as z) {
        <div class="field"><label for="z-n">Name</label><input id="z-n" class="input" maxlength="80" placeholder="Inside the city" [ngModel]="z.name" (ngModelChange)="patch({ name: $event })" /></div>
        <div class="field"><label for="z-a">Cities and regions</label><textarea id="z-a" class="input" rows="4" placeholder="Dhaka, Gazipur" [ngModel]="z.areas" (ngModelChange)="patch({ areas: $event })"></textarea><span class="field-hint">Separate with commas. “Dhaka” also covers “Dhaka City”. A city comes before a region when both match.</span></div>
        <div class="field-row"><div class="field"><label for="z-f">Price</label><input id="z-f" class="input" type="number" min="0" step="0.01" [ngModel]="z.fee" (ngModelChange)="patch({ fee: +$event || 0 })" /></div><div class="field"><label for="z-t">Free above <span class="optional">Optional</span></label><input id="z-t" class="input" type="number" min="0" step="0.01" [ngModel]="z.freeAbove" (ngModelChange)="patch({ freeAbove: $event === '' || $event === null ? null : +$event })" /></div></div>
        <div class="field-row"><div class="field"><label for="z-1">Fastest, in days</label><input id="z-1" class="input" type="number" min="0" max="90" step="1" [ngModel]="z.minDays" (ngModelChange)="patch({ minDays: +$event || 0 })" /></div><div class="field"><label for="z-2">Slowest, in days</label><input id="z-2" class="input" type="number" min="0" max="90" step="1" [ngModel]="z.maxDays" (ngModelChange)="patch({ maxDays: +$event || 0 })" /></div></div>
        <div class="field"><label for="z-o">Order <span class="optional">Lower numbers are checked first</span></label><input id="z-o" class="input" type="number" min="0" step="1" [ngModel]="z.sortOrder" (ngModelChange)="patch({ sortOrder: +$event || 0 })" /></div>
        <label class="toggle-row"><span><strong>In use</strong></span><button type="button" class="switch" role="switch" [attr.aria-checked]="z.isActive" aria-label="In use" (click)="patch({ isActive: !z.isActive })"><span class="switch-knob"></span></button></label>
      }
      <div drawer-footer class="drawer-actions"><button type="button" class="btn btn-ghost" (click)="form.set(null)">Cancel</button><span class="spacer"></span><button type="button" class="btn btn-primary" (click)="save()" [disabled]="saving()">Save</button></div>
    </studio-drawer>`
})
export class DeliveryZonesComponent implements OnInit {
  private api = inject(StudioService); private toast = inject(ToastService); private confirm = inject(ConfirmService);
  zones = signal<DeliveryZone[]>([]); form = signal<DeliveryZone | null>(null); saving = signal(false);
  ngOnInit() { this.load(); }
  load() { this.api.zones().subscribe({ next: z => this.zones.set(z), error: e => this.toast.error(e, 'Delivery areas could not be loaded.') }); }
  edit(z?: DeliveryZone) { this.form.set(z ? { ...z } : { id: '', name: '', areas: '', fee: 0, freeAbove: null, minDays: 1, maxDays: 3, sortOrder: this.zones().length, isActive: true }); }
  patch(c: Partial<DeliveryZone>) { this.form.update(f => f && { ...f, ...c }); }
  save() {
    const z = this.form(); if (!z) return;
    if (!z.name.trim() || !z.areas.trim() || z.fee < 0 || z.maxDays < z.minDays) { this.toast.show(z.maxDays < z.minDays ? 'The slowest time can’t be shorter than the fastest.' : 'Give the area a name and at least one city or region.', 'error'); return; }
    this.saving.set(true);
    this.api.saveZone({ ...z, name: z.name.trim(), areas: z.areas.trim() }).subscribe({ next: () => { this.saving.set(false); this.form.set(null); this.toast.success('Delivery area saved.'); this.load(); }, error: e => { this.saving.set(false); this.toast.error(e, 'The area could not be saved.'); } });
  }
  async remove(z: DeliveryZone) {
    const last = this.zones().filter(x => x.isActive && x.id !== z.id).length === 0;
    if (!await this.confirm.ask({ title: `Delete “${z.name}”?`, message: last ? 'It is the last area, so everyone pays the price from Settings again.' : 'Customers there pay the price from Settings, unless another area matches.', confirmLabel: 'Delete area', danger: true })) return;
    this.api.deleteZone(z.id).subscribe({ next: () => { this.toast.success('Delivery area deleted.'); this.load(); }, error: e => this.toast.error(e) });
  }
}
