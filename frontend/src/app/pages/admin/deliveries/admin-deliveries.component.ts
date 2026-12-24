import { allPages } from '../../../core/services/all-pages';
import { LiveService } from '../../../core/services/live.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, DestroyRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DeliveryPartnerService } from '../../../core/services/delivery-partner.service';
import { DeliveryPartner } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { DeliveryZonesComponent } from './delivery-zones.component';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmService, ToastService } from '../ui/feedback';

interface PartnerForm { name: string; phone: string; email: string; trackingUrlTemplate: string; notes: string; isActive: boolean; }
const empty = (): PartnerForm => ({ name: '', phone: '', email: '', trackingUrlTemplate: '', notes: '', isActive: true });

@Component({
  selector: 'app-admin-deliveries',
  standalone: true,
  imports: [DeliveryZonesComponent, FormsModule, IconComponent, DrawerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-deliveries.component.html'
})
export class AdminDeliveriesComponent implements OnInit {
  readonly isAdmin = inject(AuthService).isAdmin;
  private svc = inject(DeliveryPartnerService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);

  items = signal<DeliveryPartner[]>([]);
  loading = signal(true);
  search = signal('');
  status = signal<'' | 'active' | 'hidden'>('');
  filtered = computed(() => {
    const q = this.search().trim().toLowerCase(), s = this.status();
    return this.items().filter(p => (!q || p.name.toLowerCase().includes(q) || (p.phone ?? '').includes(q)) && (!s || (s === 'active') === p.isActive));
  });

  drawerOpen = signal(false);
  editing = signal<DeliveryPartner | null>(null);
  form = signal<PartnerForm>(empty());
  private snapshot = '';
  submitted = signal(false);
  saving = signal(false);
  nameError = computed(() => !this.form().name.trim() ? 'Give the partner a name.' : '');

  constructor() { inject(LiveService).on(['deliveries'], inject(DestroyRef), () => this.load()); }
  ngOnInit() { this.load(); }
  load() {
    this.loading.set(true);
    allPages(p => this.svc.getAll(p)).subscribe({
      next: list => { this.items.set([...list].sort((a, b) => a.name.localeCompare(b.name))); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Delivery partners could not be loaded.'); }
    });
  }

  openCreate() { this.editing.set(null); this.setForm(empty()); this.drawerOpen.set(true); }
  openEdit(p: DeliveryPartner) {
    this.editing.set(p);
    this.setForm({ name: p.name, phone: p.phone ?? '', email: p.email ?? '', trackingUrlTemplate: p.trackingUrlTemplate ?? '', notes: p.notes ?? '', isActive: p.isActive });
    this.drawerOpen.set(true);
  }
  private setForm(f: PartnerForm) { this.form.set(f); this.snapshot = JSON.stringify(f); this.submitted.set(false); }
  patch(change: Partial<PartnerForm>) { this.form.update(f => ({ ...f, ...change })); }
  async closeDrawer() {
    if (JSON.stringify(this.form()) !== this.snapshot && !await this.confirm.ask({ title: 'Discard changes?', message: 'You have unsaved changes to this delivery partner.', confirmLabel: 'Discard', danger: true })) return;
    this.drawerOpen.set(false);
  }

  save() {
    this.submitted.set(true);
    if (this.nameError()) return;
    const f = this.form(), edit = this.editing();
    const body = {
      name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null,
      trackingUrlTemplate: f.trackingUrlTemplate.trim() || null, notes: f.notes.trim() || null, isActive: f.isActive
    };
    this.saving.set(true);
    (edit ? this.svc.update(edit.id, body) : this.svc.create(body)).subscribe({
      next: p => { this.saving.set(false); this.snapshot = JSON.stringify(this.form()); this.drawerOpen.set(false); this.toast.success(`${p.name} ${edit ? 'saved' : 'created'}.`); this.load(); },
      error: err => { this.saving.set(false); this.toast.error(err, 'The delivery partner could not be saved.'); }
    });
  }

  toggleActive(p: DeliveryPartner) {
    this.svc.update(p.id, { name: p.name, phone: p.phone ?? null, email: p.email ?? null, trackingUrlTemplate: p.trackingUrlTemplate ?? null, notes: p.notes ?? null, isActive: !p.isActive }).subscribe({
      next: () => { this.items.update(list => list.map(x => x.id === p.id ? { ...x, isActive: !p.isActive } : x)); this.toast.success(`${p.name} is now ${!p.isActive ? 'active' : 'hidden'}.`); },
      error: err => this.toast.error(err)
    });
  }

  async remove(p: DeliveryPartner) {
    if (!await this.confirm.ask({ title: `Delete “${p.name}”?`, message: 'Orders already assigned keep the partner’s name on file; new assignments won’t offer this partner.', confirmLabel: 'Delete partner', danger: true })) return;
    this.svc.delete(p.id).subscribe({ next: () => { this.toast.success(`${p.name} deleted.`); this.load(); }, error: err => this.toast.error(err, 'The delivery partner could not be deleted.') });
  }
}
