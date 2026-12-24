import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

/** Cross-page signals inside the Studio, e.g. refresh the sidebar's pending-orders badge. */
@Injectable({ providedIn: 'root' })
export class StudioEvents {
  readonly ordersChanged = new Subject<void>();
  readonly questionsChanged = new Subject<void>();
}
