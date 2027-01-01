import { Directive, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';

/** The smaller copies the API makes of every uploaded photo. Photos from elsewhere have none and are used as they are. */
const SIZED = /-w1600\.webp$/;
export function photo(url: string | null | undefined, width: 400 | 800 | 1600) { return url?.replace(SIZED, `-w${width}.webp`) ?? ''; }

/** True for a product on a plain white background: at least three corners are white (the product may touch one). Only photos from this site can be read. */
function isCutout(img: HTMLImageElement): boolean {
  if (!img.naturalWidth || new URL(img.currentSrc || img.src, location.href).origin !== location.origin) return false;
  const c = document.createElement('canvas'), n = c.width = c.height = 16, g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return false;
  try {
    g.drawImage(img, 0, 0, n, n);
    return [[0, 0], [n - 1, 0], [0, n - 1], [n - 1, n - 1]].filter(([x, y]) => g.getImageData(x, y, 1, 1).data.every(v => v > 244)).length > 2;
  } catch { return false; }
}

/** Lets the browser pick the size it needs. `sizes` says how wide the photo is shown. A product on white is shown whole (`.cutout` in styles.css), other photos fill their frame. */
@Directive({ selector: 'img[photo]', standalone: true, host: { '[attr.sizes]': 'set() ? sizes() : null', '[attr.srcset]': 'set()', '[src]': 'src()', '[class.cutout]': 'cutout()', '(load)': 'check()' } })
export class PhotoDirective {
  readonly photo = input.required<string | null | undefined>();
  readonly sizes = input('(max-width: 860px) 50vw, 320px');
  readonly set = computed(() => { const u = this.photo(); return u && SIZED.test(u) ? ([400, 800, 1600] as const).map(w => `${photo(u, w)} ${w}w`).join(', ') : null; });
  readonly src = computed(() => photo(this.photo(), 800) || '/no-photo.svg');
  protected readonly cutout = signal(false);
  private readonly img = inject<ElementRef<HTMLImageElement>>(ElementRef).nativeElement;
  // A photo in the server's HTML can finish loading before the page starts listening.
  constructor() { afterNextRender(() => { if (this.img.complete) this.check(); }); }
  protected check() { this.cutout.set(SIZED.test(this.photo() ?? '') && isCutout(this.img)); }
}
