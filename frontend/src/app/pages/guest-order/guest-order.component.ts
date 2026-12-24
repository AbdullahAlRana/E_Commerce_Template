import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { GuestOrderService } from '../../core/services/guest-order.service';
import { ConfirmDialogComponent, ToastsComponent } from '../admin/ui/feedback';
import { AccountOrderDetailComponent } from '../account/order-detail.component';

/** One order of a shopper without an account, opened from the confirmation email or right after ordering. */
@Component({
  selector: 'app-guest-order', standalone: true, imports: [AccountOrderDetailComponent, ToastsComponent, ConfirmDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush, encapsulation: ViewEncapsulation.None,
  styleUrls: ['../admin/studio.css', '../account/account.css'],
  template: `<div class="studio studio-embedded" data-theme="light"><app-account-order-detail /><studio-toasts /><studio-confirm /></div>`
})
export class GuestOrderComponent {
  constructor() {
    const route = inject(ActivatedRoute), id = route.snapshot.paramMap.get('id')!, key = route.snapshot.fragment;
    if (!key) return;
    inject(GuestOrderService).keep(id, key);
    // Out of the address bar, so that a copied link or a screenshot doesn't give the order away.
    void inject(Router).navigate([], { relativeTo: route, fragment: undefined, queryParamsHandling: 'preserve', replaceUrl: true });
  }
}
