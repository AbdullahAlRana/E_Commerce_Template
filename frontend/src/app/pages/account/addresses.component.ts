import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AddressService } from '../../core/services/address.service';
import { Address } from '../../core/models';
import { IconComponent } from '../admin/ui/icon.component';
import { DrawerComponent } from '../admin/ui/drawer.component';
import { ConfirmService, ToastService } from '../admin/ui/feedback';
import { AccountState } from './account-state';

type AddressForm = Omit<Address, 'id'>;
const empty = (): AddressForm => ({ fullName: '', phone: '', street: '', city: '', state: '', zipCode: '', country: '', isDefault: false });
const FIELDS: { key: keyof AddressForm; label: string; required: boolean }[] = [
  { key: 'fullName', label: 'Full name', required: true }, { key: 'phone', label: 'Phone', required: true }, { key: 'street', label: 'Street address', required: true },
  { key: 'city', label: 'City', required: true }, { key: 'state', label: 'State / region', required: true }, { key: 'zipCode', label: 'Postal code', required: true }, { key: 'country', label: 'Country', required: true }
];

@Component({
  selector: 'app-account-addresses',
  standalone: true,
  imports: [FormsModule, IconComponent, DrawerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head"><div><h1>Addresses</h1><p>Save where you’d like things delivered. Your default is picked automatically at checkout.</p></div>
      <button type="button" class="btn btn-primary" (click)="openCreate()"><s-icon name="plus" [size]="16" />Add address</button></header>

    @if (loading()) {
      <div class="address-grid">@for (i of [1,2]; track i) { <div class="skeleton" style="height:180px"></div> }</div>
    } @else {
      <div class="address-grid">
        @for (a of items(); track a.id) {
          <article class="address-card" [class.is-default]="a.isDefault">
            <div class="order-card-top"><strong>{{ a.fullName }}</strong>@if (a.isDefault) { <span class="badge badge-brand"><s-icon name="check" [size]="12" />Default</span> }</div>
            <address class="address">{{ a.street }}<br />{{ a.city }}, {{ a.state }} {{ a.zipCode }}<br />{{ a.country }}<br /><span class="sub">{{ a.phone }}</span></address>
            <div class="address-card-foot">
              @if (!a.isDefault) { <button type="button" class="link" (click)="makeDefault(a)">Set as default</button> }
              <span class="spacer"></span>
              <button type="button" class="icon-btn" aria-label="Edit address" title="Edit" (click)="openEdit(a)"><s-icon name="edit" [size]="16" /></button>
              <button type="button" class="icon-btn danger" aria-label="Delete address" title="Delete" (click)="remove(a)"><s-icon name="trash" [size]="16" /></button>
            </div>
          </article>
        }
        <button type="button" class="address-add" (click)="openCreate()"><s-icon name="plus" [size]="20" />Add a new address</button>
      </div>
    }

    <studio-drawer [open]="drawerOpen()" [eyebrow]="editing() ? 'Edit address' : 'New address'" [title]="form().fullName || 'Delivery address'" (closed)="close()">
      <form class="form" (ngSubmit)="save()" novalidate>
        <section class="form-section">
          @for (f of fields; track f.key) {
            @if (f.key === 'city') {
              <div class="field-row">
                @for (g of pair; track g.key) {
                  <div class="field" [class.invalid]="submitted() && !value(g.key)">
                    <label [for]="'a-' + g.key">{{ g.label }}</label>
                    <input class="input" [id]="'a-' + g.key" [name]="g.key" [ngModel]="value(g.key)" (ngModelChange)="patch(g.key, $event)" [attr.autocomplete]="auto[g.key]" />
                    @if (submitted() && !value(g.key)) { <span class="field-error">Required</span> }
                  </div>
                }
              </div>
            } @else if (f.key !== 'state') {
              <div class="field" [class.invalid]="submitted() && !value(f.key)">
                <label [for]="'a-' + f.key">{{ f.label }}</label>
                <input class="input" [id]="'a-' + f.key" [name]="f.key" [ngModel]="value(f.key)" (ngModelChange)="patch(f.key, $event)" [attr.autocomplete]="auto[f.key]" [attr.type]="f.key === 'phone' ? 'tel' : 'text'" />
                @if (submitted() && !value(f.key)) { <span class="field-error">Required</span> }
              </div>
            }
          }
          <label class="toggle-row">
            <span><strong>Use as my default address</strong><small>Selected automatically at checkout.</small></span>
            <button type="button" class="switch" role="switch" [attr.aria-checked]="form().isDefault" (click)="form.update(f => ({ ...f, isDefault: !f.isDefault }))"><span class="switch-knob"></span></button>
          </label>
        </section>
      </form>
      <div drawer-footer class="drawer-actions">
        <button type="button" class="btn btn-ghost" (click)="close()">Cancel</button><span class="spacer"></span>
        <button type="button" class="btn btn-primary" (click)="save()" [disabled]="saving()">@if (saving()) { <span class="spinner"></span>Saving… } @else { {{ editing() ? 'Save address' : 'Add address' }} }</button>
      </div>
    </studio-drawer>
  `
})
export class AccountAddressesComponent implements OnInit {
  private api = inject(AddressService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private state = inject(AccountState);
  items = signal<Address[]>([]);
  loading = signal(true);
  drawerOpen = signal(false);
  editing = signal<Address | null>(null);
  form = signal<AddressForm>(empty());
  private snapshot = '';
  submitted = signal(false);
  saving = signal(false);
  readonly fields = FIELDS;
  readonly pair = FIELDS.filter(f => f.key === 'city' || f.key === 'state');
  readonly auto: Record<string, string> = { fullName: 'name', phone: 'tel', street: 'street-address', city: 'address-level2', state: 'address-level1', zipCode: 'postal-code', country: 'country-name' };
  valid = computed(() => FIELDS.every(f => !f.required || String(this.form()[f.key] ?? '').trim()));

  ngOnInit() { this.load(); }
  load() {
    this.api.getAll().subscribe({
      next: list => { this.items.set([...list].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Your addresses could not be loaded.'); }
    });
  }
  value(k: keyof AddressForm) { return String(this.form()[k] ?? '').trim(); }
  patch(k: keyof AddressForm, v: string) { this.form.update(f => ({ ...f, [k]: v })); }

  openCreate() { this.editing.set(null); this.setForm({ ...empty(), fullName: this.state.name(), phone: this.state.profile()?.phone ?? '', isDefault: !this.items().length }); this.drawerOpen.set(true); }
  openEdit(a: Address) { this.editing.set(a); const { id, ...rest } = a; this.setForm(rest); this.drawerOpen.set(true); }
  private setForm(f: AddressForm) { this.form.set(f); this.snapshot = JSON.stringify(f); this.submitted.set(false); }
  async close() {
    if (JSON.stringify(this.form()) !== this.snapshot && !await this.confirm.ask({ title: 'Discard changes?', message: 'This address hasn’t been saved.', confirmLabel: 'Discard', danger: true })) return;
    this.drawerOpen.set(false);
  }

  save() {
    this.submitted.set(true);
    if (!this.valid()) return;
    const f = this.form(), edit = this.editing();
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
    this.saving.set(true);
    (edit ? this.api.update(edit.id, body) : this.api.create(body)).subscribe({
      next: () => { this.saving.set(false); this.snapshot = JSON.stringify(this.form()); this.drawerOpen.set(false); this.toast.success(edit ? 'Address updated.' : 'Address added.'); this.load(); this.state.refresh(); },
      error: err => { this.saving.set(false); this.toast.error(err, 'The address could not be saved.'); }
    });
  }

  makeDefault(a: Address) {
    const { id, ...rest } = a;
    this.api.update(id, { ...rest, isDefault: true }).subscribe({ next: () => { this.toast.success('Default address updated.'); this.load(); }, error: err => this.toast.error(err) });
  }

  async remove(a: Address) {
    if (!await this.confirm.ask({ title: 'Delete this address?', message: `${a.street}, ${a.city} will be removed from your address book. Past orders keep their delivery details.`, confirmLabel: 'Delete', danger: true })) return;
    this.api.delete(a.id).subscribe({ next: () => { this.toast.success('Address deleted.'); this.load(); this.state.refresh(); }, error: err => this.toast.error(err) });
  }
}
