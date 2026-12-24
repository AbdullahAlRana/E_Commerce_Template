import { allPages } from '../../../core/services/all-pages';
import { Subscription } from 'rxjs';
import { LiveService } from '../../../core/services/live.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, DestroyRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BrandService } from '../../../core/services/brand.service';
import { UploadService } from '../../../core/services/upload.service';
import { Brand } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';

interface BrandForm { name: string; description: string; logoUrl: string; isActive: boolean; }
const empty = (): BrandForm => ({ name: '', description: '', logoUrl: '', isActive: true });

@Component({
  selector: 'app-admin-brands',
  standalone: true,
  imports: [FormsModule, IconComponent, DrawerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-brands.component.html'
})
export class AdminBrandsComponent implements OnInit {
  private svc = inject(BrandService);
  private upload = inject(UploadService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);

  items = signal<Brand[]>([]);
  loading = signal(true);
  search = signal('');
  status = signal<'' | 'active' | 'hidden'>('');
  filtered = computed(() => {
    const q = this.search().trim().toLowerCase(), s = this.status();
    return this.items().filter(b => (!q || b.name.toLowerCase().includes(q) || (b.description ?? '').toLowerCase().includes(q)) && (!s || (s === 'active') === b.isActive));
  });

  drawerOpen = signal(false);
  editing = signal<Brand | null>(null);
  form = signal<BrandForm>(empty());
  private snapshot = '';
  submitted = signal(false);
  saving = signal(false);
  uploading = signal(false);
  nameError = computed(() => !this.form().name.trim() ? 'Give the brand a name.' : this.items().some(b => b.name.trim().toLowerCase() === this.form().name.trim().toLowerCase() && b.id !== this.editing()?.id) ? 'Another brand already uses this name.' : '');

  constructor() { inject(LiveService).on(['catalog'], inject(DestroyRef), () => this.load()); }
  ngOnInit() { this.load(); }
  load() {
    this.loading.set(true);
    allPages(p => this.svc.getAll(p)).subscribe({
      next: list => { this.items.set(list.sort((a, b) => a.name.localeCompare(b.name))); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Brands could not be loaded.'); }
    });
  }

  openCreate() { this.editing.set(null); this.setForm(empty()); this.drawerOpen.set(true); }
  openEdit(b: Brand) { this.editing.set(b); this.setForm({ name: b.name, description: b.description ?? '', logoUrl: b.logoUrl ?? '', isActive: b.isActive }); this.drawerOpen.set(true); }
  private uploads?: Subscription;
  private setForm(f: BrandForm) { this.form.set(f); this.snapshot = JSON.stringify(f); this.submitted.set(false); this.uploads?.unsubscribe(); this.uploading.set(false); }
  patch(change: Partial<BrandForm>) { this.form.update(f => ({ ...f, ...change })); }
  async closeDrawer() {
    if (JSON.stringify(this.form()) !== this.snapshot && !await this.confirm.ask({ title: 'Discard changes?', message: 'You have unsaved changes to this brand.', confirmLabel: 'Discard', danger: true })) return;
    this.drawerOpen.set(false);
  }

  save() {
    this.submitted.set(true);
    if (this.nameError() || this.uploading()) return;
    const f = this.form(), edit = this.editing();
    const body = { name: f.name.trim(), description: f.description.trim() || null, logoUrl: f.logoUrl.trim() || null, isActive: f.isActive };
    this.saving.set(true);
    (edit ? this.svc.update(edit.id, body) : this.svc.create(body)).subscribe({
      next: b => { this.saving.set(false); this.snapshot = JSON.stringify(this.form()); this.drawerOpen.set(false); this.toast.success(`${b.name} ${edit ? 'saved' : 'created'}.`); this.load(); },
      error: err => { this.saving.set(false); this.toast.error(err, 'The brand could not be saved.'); }
    });
  }

  toggleActive(b: Brand) {
    this.svc.update(b.id, { name: b.name, description: b.description ?? null, logoUrl: b.logoUrl ?? null, isActive: !b.isActive }).subscribe({
      next: () => { this.items.update(list => list.map(x => x.id === b.id ? { ...x, isActive: !b.isActive } : x)); this.toast.success(`${b.name} is now ${!b.isActive ? 'active' : 'hidden'}.`); },
      error: err => this.toast.error(err)
    });
  }

  async remove(b: Brand) {
    if (!await this.confirm.ask({ title: `Delete “${b.name}”?`, message: 'Products from this brand will keep their details but lose the brand label.', confirmLabel: 'Delete brand', danger: true })) return;
    this.svc.delete(b.id).subscribe({ next: () => { this.toast.success(`${b.name} deleted.`); this.load(); }, error: err => this.toast.error(err, 'The brand could not be deleted.') });
  }

  onFile(input: HTMLInputElement) {
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.uploads?.unsubscribe();
    this.uploads = this.upload.image(file).subscribe({
      next: url => { this.patch({ logoUrl: url }); this.uploading.set(false); },
      error: err => { this.uploading.set(false); this.toast.error(err, 'The logo could not be uploaded.'); }
    });
  }
}
