import { AfterViewInit, ChangeDetectionStrategy, Component, ViewEncapsulation, ElementRef, OnDestroy, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TextStyleKit } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extensions';
import { UploadService } from '../../../core/services/upload.service';
import { ToastService } from './feedback';
import { IconComponent } from './icon.component';

const SIZES = [{ label: 'Small', value: '13px' }, { label: 'Normal', value: '' }, { label: 'Large', value: '18px' }, { label: 'Larger', value: '22px' }, { label: 'Huge', value: '28px' }];
const COLORS = ['#20251f', '#5b6259', '#3d6a49', '#2f6fb0', '#b5523f', '#c2851f', '#7b4fa3'];
const HIGHLIGHTS = ['#fff3bf', '#e3f3e9', '#e8eefb', '#fbe8e6', '#f1e9fb'];

/**
 * Rich text editor (Tiptap) for admin-written content such as product descriptions.
 * Emits HTML; the API sanitises it again before storing.
 */
@Component({
  selector: 'studio-rich-editor',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Editor content uses the same typography as the storefront (prose.css).
  encapsulation: ViewEncapsulation.None,
  styleUrls: ['../../../shared/prose.css', './rich-editor.component.css'],
  template: `
    <div class="rte" [class.focused]="focused()">
      <div class="rte-bar" role="toolbar" aria-label="Formatting">
        <select class="rte-select" (change)="setBlock($any($event.target).value)" aria-label="Text style">
          @for (b of blocks; track b.value) { <option [value]="b.value" [selected]="block() === b.value">{{ b.label }}</option> }
        </select>
        <select class="rte-select" (change)="setSize($any($event.target).value)" aria-label="Text size">
          @for (s of sizes; track s.label) { <option [value]="s.value" [selected]="size() === s.value">{{ s.label }}</option> }
        </select>
        <span class="rte-sep"></span>
        <button type="button" class="rte-btn" [class.on]="is('bold')" (click)="run(c => c.toggleBold())" title="Bold (Ctrl B)" aria-label="Bold"><b>B</b></button>
        <button type="button" class="rte-btn" [class.on]="is('italic')" (click)="run(c => c.toggleItalic())" title="Italic (Ctrl I)" aria-label="Italic"><i>I</i></button>
        <button type="button" class="rte-btn" [class.on]="is('underline')" (click)="run(c => c.toggleUnderline())" title="Underline (Ctrl U)" aria-label="Underline"><u>U</u></button>
        <button type="button" class="rte-btn" [class.on]="is('strike')" (click)="run(c => c.toggleStrike())" title="Strikethrough" aria-label="Strikethrough"><s>S</s></button>
        <div class="rte-pop">
          <button type="button" class="rte-btn" (click)="toggleMenu('color')" title="Text colour" aria-label="Text colour" [attr.aria-expanded]="menu() === 'color'">
            <span class="rte-a">A<i [style.background]="currentColor() || '#20251f'"></i></span></button>
          @if (menu() === 'color') {
            <div class="rte-menu swatches">
              <span class="rte-menu-label">Text</span>
              @for (c of colors; track c) { <button type="button" class="swatch" [style.background]="c" (click)="run(x => x.setColor(c)); menu.set(null)" [attr.aria-label]="'Colour ' + c"></button> }
              <button type="button" class="swatch none" (click)="run(x => x.unsetColor()); menu.set(null)" aria-label="Default colour">×</button>
              <span class="rte-menu-label">Highlight</span>
              @for (c of highlights; track c) { <button type="button" class="swatch" [style.background]="c" (click)="run(x => x.setBackgroundColor(c)); menu.set(null)" [attr.aria-label]="'Highlight ' + c"></button> }
              <button type="button" class="swatch none" (click)="run(x => x.unsetBackgroundColor()); menu.set(null)" aria-label="No highlight">×</button>
            </div>
          }
        </div>
        <span class="rte-sep"></span>
        <button type="button" class="rte-btn" [class.on]="isAlign('left')" (click)="run(c => c.setTextAlign('left'))" title="Align left" aria-label="Align left"><s-icon name="menu" [size]="15" /></button>
        <button type="button" class="rte-btn" [class.on]="isAlign('center')" (click)="run(c => c.setTextAlign('center'))" title="Centre" aria-label="Centre"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M5 18h14"/></svg></button>
        <button type="button" class="rte-btn" [class.on]="isAlign('right')" (click)="run(c => c.setTextAlign('right'))" title="Align right" aria-label="Align right"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M10 12h10M6 18h14"/></svg></button>
        <span class="rte-sep"></span>
        <button type="button" class="rte-btn" [class.on]="is('bulletList')" (click)="run(c => c.toggleBulletList())" title="Bulleted list" aria-label="Bulleted list"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/></svg></button>
        <button type="button" class="rte-btn" [class.on]="is('orderedList')" (click)="run(c => c.toggleOrderedList())" title="Numbered list" aria-label="Numbered list"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 6h10M10 12h10M10 18h10M4 5h1v4M4 9h2M4 15h2l-2 3h2"/></svg></button>
        <button type="button" class="rte-btn" [class.on]="is('blockquote')" (click)="run(c => c.toggleBlockquote())" title="Quote" aria-label="Quote"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M7 7h4v4c0 3-1.5 5-4 6l-.7-1.4C7.7 14.8 8.5 13.6 8.6 12H7V7zm8 0h4v4c0 3-1.5 5-4 6l-.7-1.4c1.4-.8 2.2-2 2.3-3.6H15V7z"/></svg></button>
        <span class="rte-sep"></span>
        <button type="button" class="rte-btn" [class.on]="is('link')" (click)="link()" title="Link" aria-label="Link"><s-icon name="link" [size]="15" /></button>
        <label class="rte-btn" title="Insert image" aria-label="Insert image"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" (change)="image($any($event.target))" hidden /><s-icon [name]="uploading() ? 'refresh' : 'image'" [size]="15" /></label>
        <div class="rte-pop">
          <button type="button" class="rte-btn" [class.on]="is('table')" (click)="toggleMenu('table')" title="Table" aria-label="Table" [attr.aria-expanded]="menu() === 'table'"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3 10h18M3 15h18M9 5v14M15 5v14"/></svg></button>
          @if (menu() === 'table') {
            <div class="rte-menu list">
              @if (!is('table')) {
                <button type="button" (click)="run(c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })); menu.set(null)">Insert 3 × 3 table</button>
                <button type="button" (click)="run(c => c.insertTable({ rows: 5, cols: 2, withHeaderRow: false })); menu.set(null)">Insert specs table (2 columns)</button>
              } @else {
                <button type="button" (click)="run(c => c.addRowAfter())">Add row below</button>
                <button type="button" (click)="run(c => c.addColumnAfter())">Add column right</button>
                <button type="button" (click)="run(c => c.toggleHeaderRow())">Toggle header row</button>
                <button type="button" (click)="run(c => c.mergeOrSplit())">Merge / split cells</button>
                <button type="button" (click)="run(c => c.deleteRow())">Delete row</button>
                <button type="button" (click)="run(c => c.deleteColumn())">Delete column</button>
                <button type="button" class="danger" (click)="run(c => c.deleteTable()); menu.set(null)">Delete table</button>
              }
            </div>
          }
        </div>
        <button type="button" class="rte-btn" (click)="run(c => c.setHorizontalRule())" title="Divider" aria-label="Divider"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 12h18"/></svg></button>
        <span class="rte-sep"></span>
        <button type="button" class="rte-btn" (click)="run(c => c.undo())" title="Undo (Ctrl Z)" aria-label="Undo"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg></button>
        <button type="button" class="rte-btn" (click)="run(c => c.redo())" title="Redo (Ctrl Shift Z)" aria-label="Redo"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg></button>
        <button type="button" class="rte-btn" (click)="run(c => c.unsetAllMarks().clearNodes())" title="Clear formatting" aria-label="Clear formatting"><s-icon name="close" [size]="14" /></button>
      </div>
      <div #host class="rte-body prose-content" [style.min-height.px]="minHeight()"></div>
      <div class="rte-foot"><span>{{ words() }} {{ words() === 1 ? 'word' : 'words' }}</span><span>Tip: paste from a document to keep headings, lists and tables.</span></div>
    </div>`
})
export class RichEditorComponent implements AfterViewInit, OnDestroy {
  value = input<string>('');
  placeholder = input('Write something…');
  minHeight = input(220);
  valueChange = output<string>();

  private host = viewChild.required<ElementRef<HTMLElement>>('host');
  private upload = inject(UploadService);
  private toast = inject(ToastService);
  private editor?: Editor;
  readonly sizes = SIZES; readonly colors = COLORS; readonly highlights = HIGHLIGHTS;
  readonly blocks = [{ value: 'p', label: 'Paragraph' }, { value: 'h2', label: 'Heading' }, { value: 'h3', label: 'Subheading' }, { value: 'h4', label: 'Small heading' }];

  /** Bumped on every editor transaction so toolbar state recomputes. */
  private tick = signal(0);
  focused = signal(false);
  menu = signal<'color' | 'table' | null>(null);
  uploading = signal(false);
  words = signal(0);

  constructor() {
    // Outside value changed (e.g. a different product was opened): load it without echoing back.
    effect(() => {
      const v = this.value() ?? '';
      untracked(() => { if (this.editor && v !== this.html()) this.editor.commands.setContent(this.normalise(v), { emitUpdate: false }); this.count(); });
    });
  }

  ngAfterViewInit() {
    this.editor = new Editor({
      element: this.host().nativeElement,
      extensions: [
        StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }),
        TextStyleKit, TextAlign.configure({ types: ['heading', 'paragraph'] }), Image.configure({ inline: false }),
        TableKit.configure({ table: { resizable: false } }),
        Placeholder.configure({ placeholder: () => this.placeholder() })
      ],
      content: this.normalise(this.value() ?? ''),
      editorProps: { attributes: { 'aria-label': this.placeholder(), 'aria-multiline': 'true', role: 'textbox' } },
      onUpdate: () => { this.count(); this.valueChange.emit(this.html()); },
      onTransaction: () => this.tick.update(t => t + 1),
      onFocus: () => this.focused.set(true),
      onBlur: () => this.focused.set(false)
    });
    this.count();
  }
  ngOnDestroy() { this.editor?.destroy(); }

  /** Plain text from before the editor existed becomes paragraphs. */
  private normalise(v: string) {
    if (!v || /<\/?[a-z][\s\S]*>/i.test(v)) return v;
    return v.split(/\n{2,}/).map(p => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('');
  }
  private html() { const h = this.editor?.getHTML() ?? ''; return h === '<p></p>' ? '' : h; }
  private count() { const t = this.editor?.getText().trim() ?? ''; this.words.set(t ? t.split(/\s+/).length : 0); }

  run(fn: (c: any) => any) { if (!this.editor) return; fn(this.editor.chain().focus()).run(); }
  is(name: string) { this.tick(); return !!this.editor?.isActive(name); }
  isAlign(a: string) { this.tick(); return !!this.editor?.isActive({ textAlign: a }); }
  block() { this.tick(); const e = this.editor; if (!e) return 'p'; for (const l of [2, 3, 4]) if (e.isActive('heading', { level: l })) return 'h' + l; return 'p'; }
  size() { this.tick(); return (this.editor?.getAttributes('textStyle')['fontSize'] as string) ?? ''; }
  currentColor() { this.tick(); return this.editor?.getAttributes('textStyle')['color'] as string | undefined; }
  setBlock(v: string) { this.run(c => v === 'p' ? c.setParagraph() : c.setHeading({ level: +v.slice(1) })); }
  setSize(v: string) { this.run(c => v ? c.setFontSize(v) : c.unsetFontSize()); }
  toggleMenu(m: 'color' | 'table') { this.menu.set(this.menu() === m ? null : m); }

  link() {
    if (!this.editor) return;
    const prev = this.editor.getAttributes('link')['href'] as string | undefined;
    const url = prompt('Link address (leave empty to remove)', prev ?? 'https://');
    if (url === null) return;
    if (!url.trim() || url.trim() === 'https://') { this.run(c => c.extendMarkRange('link').unsetLink()); return; }
    if (!/^(https?:\/\/|mailto:|\/)/i.test(url.trim())) { this.toast.show('Links must start with https://, mailto: or /', 'error'); return; }
    this.run(c => c.extendMarkRange('link').setLink({ href: url.trim(), target: url.startsWith('/') ? null : '_blank' }));
  }

  image(input: HTMLInputElement) {
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.upload.image(file).subscribe({
      next: src => { this.uploading.set(false); this.run(c => c.setImage({ src, alt: file.name.replace(/\.[^.]+$/, '') })); },
      error: err => { this.uploading.set(false); this.toast.error(err, 'The image could not be uploaded.'); }
    });
  }
}
