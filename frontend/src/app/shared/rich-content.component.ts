import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { DOCUMENT } from '@angular/common';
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
  private doc = inject(DOCUMENT);
  safe = computed<SafeHtml>(() => this.dom.bypassSecurityTrustHtml(clean(this.html() ?? '', this.doc)));
}

/** Parses into a detached document, where scripts don't run and images don't load. Also works on the server, which has no DOMParser. */
function parse(html: string, doc: Document) { const d = doc.implementation.createHTMLDocument(''); d.body.innerHTML = html; return d.body; }
function childElements(el: Element) { const out: Element[] = []; for (let c = el.firstElementChild; c; c = c.nextElementSibling) out.push(c); return out; }

export function clean(input: string, owner: Document): string {
  if (!input.trim()) return '';
  // Plain text from before the editor existed: keep paragraphs and line breaks.
  if (!/<\/?[a-z][\s\S]*>/i.test(input)) {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return input.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  }
  const body = parse(input, owner);
  const walk = (el: Element) => {
    for (const child of childElements(el)) {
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
  walk(body);
  return body.innerHTML;
}

/** Plain-text excerpt of rich content, for meta descriptions and summaries. */
export function excerpt(input: string | null | undefined, owner: Document, max = 160): string {
  if (!input) return '';
  // A space between blocks, so "Heading" and "text" don't run together.
  const text = parse(input.replace(/<\/(p|h\d|li|td|th|tr|div)>|<br\s*\/?>/gi, '$& '), owner).textContent ?? '';
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : flat;
}
