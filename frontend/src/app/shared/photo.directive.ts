import { Directive, computed, input } from '@angular/core';

/** The smaller copies the API makes of every uploaded photo. Photos from elsewhere have none and are used as they are. */
const SIZED = /-w1600\.webp$/;
export function photo(url: string | null | undefined, width: 400 | 800 | 1600) { return url?.replace(SIZED, `-w${width}.webp`) ?? ''; }

/** Lets the browser pick the size it needs. `sizes` says how wide the photo is shown. */
@Directive({ selector: 'img[photo]', standalone: true, host: { '[attr.sizes]': 'set() ? sizes() : null', '[attr.srcset]': 'set()', '[src]': 'src()' } })
export class PhotoDirective {
  readonly photo = input.required<string | null | undefined>();
  readonly sizes = input('(max-width: 860px) 50vw, 320px');
  readonly set = computed(() => { const u = this.photo(); return u && SIZED.test(u) ? ([400, 800, 1600] as const).map(w => `${photo(u, w)} ${w}w`).join(', ') : null; });
  readonly src = computed(() => photo(this.photo(), 800) || '/no-photo.svg');
}
