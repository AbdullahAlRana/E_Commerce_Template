import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CategoryService } from '../../../core/services/category.service';
import { UploadService } from '../../../core/services/upload.service';
import { Category } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';

interface CategoryForm { name: string; description: string; imageUrl: string; parentCategoryId: string; isActive: boolean; }
const empty = (): CategoryForm => ({ name: '', description: '', imageUrl: '', parentCategoryId: '', isActive: true });

@Component({
  selector: 'app-admin-categories',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, DrawerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-categories.component.html'
})
export class AdminCategoriesComponent implements OnInit {
  private svc = inject(CategoryService);
  private upload = inject(UploadService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  items = signal<Category[]>([]);
  loading = signal(true);
  search = signal('');
  view = signal<'grid' | 'list'>((localStorage.getItem('studio.categories.view') as 'grid' | 'list') || 'grid');
  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return q ? this.items().filter(c => c.name.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q)) : this.items();
  });

  drawerOpen = signal(false);
  editing = signal<Category | null>(null);
  form = signal<CategoryForm>(empty());
  private snapshot = '';
  submitted = signal(false);
  saving = signal(false);
  uploading = signal(false);
  nameError = computed(() => !this.form().name.trim() ? 'Give the category a name.' : this.items().some(c => c.name.trim().toLowerCase() === this.form().name.trim().toLowerCase() && c.id !== this.editing()?.id) ? 'Another category already uses this name.' : '');
  parentOptions = computed(() => this.items().filter(c => c.id !== this.editing()?.id));

  ngOnInit() {
    this.load();
    if (this.route.snapshot.queryParamMap.get('new')) { this.openCreate(); this.router.navigate([], { queryParams: {}, replaceUrl: true }); }
  }
  load() {
    this.loading.set(true);
    this.svc.getAll({ pageSize: 100 }).subscribe({
      next: r => { this.items.set(r.items); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Categories could not be loaded.'); }
    });
  }
  setView(v: 'grid' | 'list') { this.view.set(v); localStorage.setItem('studio.categories.view', v); }
  parentName(id?: string) { return id ? this.items().find(c => c.id === id)?.name : undefined; }

  openCreate() { this.editing.set(null); this.setForm(empty()); this.drawerOpen.set(true); }
  openEdit(c: Category) {
    this.editing.set(c);
    this.setForm({ name: c.name, description: c.description ?? '', imageUrl: c.imageUrl ?? '', parentCategoryId: c.parentCategoryId ?? '', isActive: c.isActive });
    this.drawerOpen.set(true);
  }
  private setForm(f: CategoryForm) { this.form.set(f); this.snapshot = JSON.stringify(f); this.submitted.set(false); }
  patch(change: Partial<CategoryForm>) { this.form.update(f => ({ ...f, ...change })); }
  async closeDrawer() {
    if (JSON.stringify(this.form()) !== this.snapshot && !await this.confirm.ask({ title: 'Discard changes?', message: 'You have unsaved changes to this category.', confirmLabel: 'Discard', danger: true })) return;
    this.drawerOpen.set(false);
  }

  save() {
    this.submitted.set(true);
    if (this.nameError()) return;
    const f = this.form(), edit = this.editing();
    const body = { name: f.name.trim(), description: f.description.trim() || null, imageUrl: f.imageUrl.trim() || null, parentCategoryId: f.parentCategoryId || null, isActive: f.isActive };
    this.saving.set(true);
    (edit ? this.svc.update(edit.id, body) : this.svc.create(body)).subscribe({
      next: c => { this.saving.set(false); this.snapshot = JSON.stringify(this.form()); this.drawerOpen.set(false); this.toast.success(`${c.name} ${edit ? 'saved' : 'created'}.`); this.load(); },
      error: err => { this.saving.set(false); this.toast.error(err, 'The category could not be saved.'); }
    });
  }

  toggleActive(c: Category) {
    this.svc.update(c.id, { name: c.name, description: c.description ?? null, imageUrl: c.imageUrl ?? null, parentCategoryId: c.parentCategoryId ?? null, isActive: !c.isActive }).subscribe({
      next: () => { this.items.update(list => list.map(x => x.id === c.id ? { ...x, isActive: !c.isActive } : x)); this.toast.success(`${c.name} is now ${!c.isActive ? 'visible' : 'hidden'}.`); },
      error: err => this.toast.error(err)
    });
  }

  async remove(c: Category) {
    const message = c.productCount
      ? `${c.productCount} product${c.productCount > 1 ? 's are' : ' is'} still in this category. Move them first, or they’ll stay linked to a deleted category.`
      : 'This can’t be undone from the Studio.';
    if (!await this.confirm.ask({ title: `Delete “${c.name}”?`, message, confirmLabel: 'Delete category', danger: true })) return;
    this.svc.delete(c.id).subscribe({ next: () => { this.toast.success(`${c.name} deleted.`); this.load(); }, error: err => this.toast.error(err, 'The category could not be deleted.') });
  }

  onFile(input: HTMLInputElement) {
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.upload.image(file).subscribe({
      next: url => { this.patch({ imageUrl: url }); this.uploading.set(false); },
      error: err => { this.uploading.set(false); this.toast.error(err, 'The image could not be uploaded.'); }
    });
  }
}
