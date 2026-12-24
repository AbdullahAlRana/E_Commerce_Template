import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { LiveService } from '../../../core/services/live.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, DestroyRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CategoryService } from '../../../core/services/category.service';
import { UploadService } from '../../../core/services/upload.service';
import { CategoryNode, MAX_CATEGORY_DEPTH } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';

interface CategoryForm { name: string; description: string; imageUrl: string; parentCategoryId: string; isActive: boolean; }
interface Row { node: CategoryNode; path: string[]; height: number; descendants: Set<string>; }
const empty = (parent = ''): CategoryForm => ({ name: '', description: '', imageUrl: '', parentCategoryId: parent, isActive: true });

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
  private destroy = inject(DestroyRef);
  readonly maxDepth = MAX_CATEGORY_DEPTH;
  readonly levels = Array.from({ length: MAX_CATEGORY_DEPTH }, (_, i) => i + 1);

  tree = signal<CategoryNode[]>([]);
  loading = signal(true);
  search = signal('');
  expanded = signal<Set<string>>(new Set());

  /** Every category with its ancestry, subtree height and descendants, in tree order. */
  rows = computed(() => {
    const out: Row[] = [];
    const walk = (list: CategoryNode[], path: string[]): { height: number; ids: string[] } => {
      let maxH = 0; const ids: string[] = [];
      for (const n of list) {
        const row: Row = { node: n, path: [...path, n.name], height: 1, descendants: new Set() };
        out.push(row);
        const sub = walk(n.children, row.path);
        row.height = 1 + sub.height; sub.ids.forEach(id => row.descendants.add(id));
        maxH = Math.max(maxH, row.height); ids.push(n.id, ...sub.ids);
      }
      return { height: maxH, ids };
    };
    walk(this.tree(), []);
    return out;
  });
  byId = computed(() => new Map(this.rows().map(r => [r.node.id, r])));
  stats = computed(() => {
    const r = this.rows();
    return { total: r.length, top: this.tree().length, deepest: r.reduce((m, x) => Math.max(m, x.node.depth), 0), hidden: r.filter(x => !x.node.isActive).length };
  });
  /** With a search, show matches plus the path to them; otherwise respect expand/collapse. */
  visible = computed(() => {
    const q = this.search().trim().toLowerCase();
    const rows = this.rows();
    if (q) {
      const keep = new Set<string>();
      rows.filter(r => r.node.name.toLowerCase().includes(q)).forEach(r => {
        keep.add(r.node.id);
        for (let p = r.node.parentCategoryId; p; p = this.byId().get(p)?.node.parentCategoryId) keep.add(p);
      });
      return rows.filter(r => keep.has(r.node.id));
    }
    const open = this.expanded();
    return rows.filter(r => { for (let p = r.node.parentCategoryId; p; p = this.byId().get(p)?.node.parentCategoryId) if (!open.has(p)) return false; return true; });
  });

  // editor / move
  drawerOpen = signal(false);
  mode = signal<'edit' | 'move'>('edit');
  editing = signal<CategoryNode | null>(null);
  form = signal<CategoryForm>(empty());
  private snapshot = '';
  submitted = signal(false);
  saving = signal(false);
  uploading = signal(false);
  nameError = computed(() => {
    const name = this.form().name.trim().toLowerCase(); const parent = this.form().parentCategoryId || undefined;
    if (!name) return 'Give the category a name.';
    const siblings = this.rows().filter(r => (r.node.parentCategoryId ?? undefined) === parent && r.node.id !== this.editing()?.id);
    return siblings.some(r => r.node.name.trim().toLowerCase() === name) ? 'There’s already a category with this name at this level.' : '';
  });
  /** Parent choices: never itself or anything inside it, and never deeper than the limit allows. */
  parentOptions = computed(() => {
    const me = this.editing() ? this.byId().get(this.editing()!.id) : undefined;
    const height = me?.height ?? 1;
    return this.rows().map(r => ({
      id: r.node.id, label: r.path.join(' › '), depth: r.node.depth,
      disabled: !!me && (r.node.id === me.node.id || me.descendants.has(r.node.id)) || r.node.depth + height > MAX_CATEGORY_DEPTH
    }));
  });
  targetLevel = computed(() => { const p = this.form().parentCategoryId; return (p ? this.byId().get(p)?.node.depth ?? 0 : 0) + 1; });
  previewPath = computed(() => { const p = this.form().parentCategoryId; return [...(p ? this.byId().get(p)?.path ?? [] : []), this.form().name.trim() || 'New category']; });

  constructor() { inject(LiveService).on(['catalog'], inject(DestroyRef), () => this.load()); }
  ngOnInit() {
    this.load();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(q => { if (q.get('new')) { this.openCreate(); void this.router.navigate([], { queryParams: {}, replaceUrl: true }); } });
  }
  load() {
    this.loading.set(true);
    this.svc.tree(true).subscribe({
      next: t => {
        const first = !this.tree().length;
        this.tree.set(t); this.loading.set(false);
        if (first) this.expanded.set(new Set(t.map(n => n.id))); // open the top level on first load
      },
      error: err => { this.loading.set(false); this.toast.error(err, 'Categories could not be loaded.'); }
    });
  }

  isOpen(id: string) { return this.expanded().has(id); }
  toggle(id: string) { const s = new Set(this.expanded()); s.has(id) ? s.delete(id) : s.add(id); this.expanded.set(s); }
  expandAll() { this.expanded.set(new Set(this.rows().filter(r => r.node.children.length).map(r => r.node.id))); }
  collapseAll() { this.expanded.set(new Set()); }
  /** Em-space indent for native <option>s, which can't be styled. */
  pad(depth: number) { return ' '.repeat(Math.max(0, depth - 1)); }
  indent(r: Row) { return (r.node.depth - 1) * 26; }

  openCreate(parent?: CategoryNode) {
    if (parent && parent.depth >= MAX_CATEGORY_DEPTH) { this.toast.show(`Categories can go ${MAX_CATEGORY_DEPTH} levels deep.`, 'error'); return; }
    this.mode.set('edit'); this.editing.set(null); this.setForm(empty(parent?.id ?? '')); this.drawerOpen.set(true);
    if (parent) { const s = new Set(this.expanded()); s.add(parent.id); this.expanded.set(s); }
  }
  openEdit(n: CategoryNode) {
    this.mode.set('edit'); this.editing.set(n);
    this.setForm({ name: n.name, description: n.description ?? '', imageUrl: n.imageUrl ?? '', parentCategoryId: n.parentCategoryId ?? '', isActive: n.isActive });
    this.drawerOpen.set(true);
  }
  openMove(n: CategoryNode) { this.openEdit(n); this.mode.set('move'); }
  private uploads?: Subscription;
  private setForm(f: CategoryForm) { this.form.set(f); this.snapshot = JSON.stringify(f); this.submitted.set(false); this.uploads?.unsubscribe(); this.uploading.set(false); }
  patch(change: Partial<CategoryForm>) { this.form.update(f => ({ ...f, ...change })); }
  async closeDrawer() {
    if (JSON.stringify(this.form()) !== this.snapshot && !await this.confirm.ask({ title: 'Discard changes?', message: 'You have unsaved changes to this category.', confirmLabel: 'Discard', danger: true })) return;
    this.drawerOpen.set(false);
  }

  save() {
    this.submitted.set(true);
    if (this.nameError() || this.uploading()) return;
    const f = this.form(), edit = this.editing();
    const body = { name: f.name.trim(), description: f.description.trim() || null, imageUrl: f.imageUrl.trim() || null, parentCategoryId: f.parentCategoryId || null, isActive: f.isActive };
    this.saving.set(true);
    const call = edit && this.mode() === 'move' ? this.svc.move(edit.id, body.parentCategoryId) : edit ? this.svc.update(edit.id, body) : this.svc.create(body);
    call.subscribe({
      next: c => {
        this.saving.set(false); this.snapshot = JSON.stringify(this.form()); this.drawerOpen.set(false);
        this.toast.success(this.mode() === 'move' ? `${c.name} moved to ${c.path.length > 1 ? c.path[c.path.length - 2].name : 'the top level'}.` : `${c.name} ${edit ? 'saved' : 'created'}.`);
        if (body.parentCategoryId) { const s = new Set(this.expanded()); s.add(body.parentCategoryId); this.expanded.set(s); }
        this.load();
      },
      error: err => { this.saving.set(false); this.toast.error(err, 'The category could not be saved.'); }
    });
  }

  toggleActive(n: CategoryNode) {
    this.svc.update(n.id, { name: n.name, description: n.description ?? null, imageUrl: n.imageUrl ?? null, parentCategoryId: n.parentCategoryId ?? null, isActive: !n.isActive }).subscribe({
      next: () => { this.toast.success(`${n.name} is now ${!n.isActive ? 'visible' : 'hidden'}${n.children.length && n.isActive ? ', along with everything inside it' : ''}.`); this.load(); },
      error: err => this.toast.error(err)
    });
  }

  async remove(n: CategoryNode) {
    if (n.children.length) { this.toast.show(`Move or delete the ${n.children.length} subcategor${n.children.length === 1 ? 'y' : 'ies'} inside “${n.name}” first.`, 'error'); return; }
    if (n.productCount) { this.toast.show(`Move the ${n.productCount} product${n.productCount === 1 ? '' : 's'} in “${n.name}” to another category first.`, 'error', { label: 'View products', run: () => this.router.navigate(['/admin/products'], { queryParams: { category: n.id } }) }); return; }
    if (!await this.confirm.ask({ title: `Delete “${n.name}”?`, message: 'It’s empty, so nothing else is affected.', confirmLabel: 'Delete category', danger: true })) return;
    this.svc.delete(n.id).subscribe({ next: () => { this.toast.success(`${n.name} deleted.`); this.load(); }, error: err => this.toast.error(err, 'The category could not be deleted.') });
  }

  onFile(input: HTMLInputElement) {
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.uploads?.unsubscribe();
    this.uploads = this.upload.image(file).subscribe({
      next: url => { this.patch({ imageUrl: url }); this.uploading.set(false); },
      error: err => { this.uploading.set(false); this.toast.error(err, 'The image could not be uploaded.'); }
    });
  }
}
