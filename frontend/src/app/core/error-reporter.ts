import { ErrorHandler, Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../environments/environment';

const RELOADED = 'everyday.reloadedAt';

/** Tells the store about unexpected errors in the browser, so they show up in Studio → Records and not only on the shopper's screen. */
@Injectable()
export class ErrorReporter extends ErrorHandler {
  private browser = isPlatformBrowser(inject(PLATFORM_ID));
  private sent = new Set<string>();

  override handleError(error: unknown) {
    super.handleError(error);
    if (!this.browser) return;
    const e = ((error as { rejection?: unknown })?.rejection ?? error) as Partial<Error> | undefined;
    // Failed requests are shown where they happen, and the API records its own errors.
    if (e instanceof HttpErrorResponse) return;
    const message = String(e?.message ?? e ?? 'Unknown error').slice(0, 500);
    if (/dynamically imported module|importing a module script|error loading dynamically/i.test(message)) { this.newVersion(); return; }
    if (this.sent.size >= 5 || this.sent.has(message)) return;
    this.sent.add(message);
    // Without the query string, which can hold private links.
    const body = JSON.stringify({ message, stack: String(e?.stack ?? '').slice(0, 4000), url: location.origin + location.pathname });
    void fetch(`${environment.apiUrl}/errors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
  }

  /** The files of this page are gone because the store was updated: load the new version, but never in a loop. */
  private newVersion() {
    if (!navigator.onLine) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < 60_000) return;
      sessionStorage.setItem(RELOADED, String(Date.now()));
      location.reload();
    } catch { /* without storage a reload could repeat for ever */ }
  }
}
