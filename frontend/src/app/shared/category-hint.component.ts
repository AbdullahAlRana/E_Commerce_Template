import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CategoryNode } from '../core/models';
import { TranslatePipe } from '../core/i18n/t.pipe';

/** First-visit bubble under the Categories button: a few category photos inviting a look inside. */
@Component({
  selector: 'app-category-hint',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="photos" aria-hidden="true">@for (src of photos(); track src; let i = $index) { <img [src]="src" [style.--i]="i" alt="" (error)="$any($event.target).remove()" /> }</span>{{ 'nav.peek' | t:{ n: categories().length } }}`,
  styles: [`
    :host{display:flex;align-items:center;gap:10px;padding:7px 18px 7px 8px;border-radius:99px;background:var(--brand-dark);color:#fff;font-size:13.5px;font-weight:600;white-space:nowrap;box-shadow:0 12px 30px rgba(20,28,22,.24);transform-origin:50% -10px;animation:pop .55s cubic-bezier(.3,1.5,.5,1) both}
    :host-context([dir=rtl]){padding:7px 8px 7px 18px}
    :host::before{content:'';position:absolute;top:-5px;left:50%;width:12px;height:12px;margin-left:-6px;border-radius:3px;background:inherit;transform:rotate(45deg)}
    :host-context(.tabbar){transform-origin:50% calc(100% + 10px)}:host-context(.tabbar)::before{top:auto;bottom:-5px}
    .photos{display:flex;flex:none}
    img{flex:none;width:36px;max-width:none;height:36px;border:2px solid var(--brand-dark);border-radius:50%;object-fit:cover;animation:hop .6s cubic-bezier(.3,1.5,.5,1) calc(.2s + var(--i)*.1s) both}
    img+img{margin-inline-start:-12px}
    @keyframes pop{from{opacity:0;transform:scale(.6)}}
    @keyframes hop{from{transform:translateY(12px) scale(.5) rotate(-20deg)}}
    @media(prefers-reduced-motion:reduce){:host,img{animation:none}}
  `]
})
export class CategoryHintComponent {
  readonly categories = input.required<CategoryNode[]>();
  photos = computed(() => this.categories().map(c => c.imageUrl).filter((u): u is string => !!u).slice(0, 3)
    .map(u => u.startsWith('https://images.unsplash.com/') ? u.replace(/([?&]w=)\d+/, '$1120') : u));
}
