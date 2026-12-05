import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

const TAGS = new Set(['P', 'BR', 'HR', 'H2', 'H3', 'H4', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'MARK', 'SPAN', 'SUB', 'SUP', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'CODE', 'PRE', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'COLGROUP', 'COL']);
const ATTRS = new Set(['href', 'target', 'rel', 'src', 'alt', 'title', 'width', 'height', 'colspan', 'rowspan', 'style']);
const CSS = new Set(['color', 'background-color', 'font-size', 'text-align', 'font-weight', 'font-style', 'text-decoration', 'min-width', 'width']);

/**
 * Renders admin-authored rich text. The API already sanitises it; this repeats the same allowlist in the
 * browser (defence in depth, and for older content saved before sanitising existed) and then keeps the
 * inline styles Angular's default sanitiser would strip (sizes, colours, alignment).
 */
@Component({
  selector: 'app-rich-content',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './prose.css',
  template: `<div class="prose-content" [innerHTML]="safe()"></div>`
})
export class RichContentComponent {
  html = input<string | null | undefined>('');
  private dom = inject(DomSanitizer);
  safe = computed<SafeHtml>(() => this.dom.bypassSecurityTrustHtml(clean(this.html() ?? '')));
}

export function clean(input: string): string {
  if (!input.trim()) return '';
  // Plain text from before the editor existed: keep paragraphs and line breaks.
  if (!/<\/?[a-z][\s\S]*>/i.test(input)) {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return input.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  }
  const doc = new DOMParser().parseFromString(`<body>${input}</body>`, 'text/html');
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (!TAGS.has(child.tagName)) { child.replaceWith(...(/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE)$/.test(child.tagName) ? [] : Array.from(child.childNodes))); continue; }
      for (const a of Array.from(child.attributes)) {
        const name = a.name.toLowerCase();
        if (!ATTRS.has(name)) { child.removeAttribute(a.name); continue; }
        if ((name === 'href' || name === 'src') && !/^(https?:|mailto:|\/(?!\/))/i.test(a.value.trim())) child.removeAttribute(a.name);
        if (name === 'style') {
          const kept = a.value.split(';').map(d => d.trim()).filter(d => { const [p, v = ''] = d.split(':'); return CSS.has(p?.trim().toLowerCase()) && !/url\(|expression|javascript/i.test(v); });
          kept.length ? child.setAttribute('style', kept.join('; ')) : child.removeAttribute('style');
        }
      }
      if (child.tagName === 'A' && child.getAttribute('target') === '_blank') child.setAttribute('rel', 'noopener noreferrer');
      walk(child);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

/** Plain-text excerpt of rich content, for meta descriptions and summaries. */
export function excerpt(input: string | null | undefined, max = 160): string {
  if (!input) return '';
  const text = new DOMParser().parseFromString(input, 'text/html').body.textContent ?? '';
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : flat;
}
