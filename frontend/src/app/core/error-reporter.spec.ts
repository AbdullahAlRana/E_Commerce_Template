import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ErrorReporter } from './error-reporter';

describe('Error reports', () => {
  it('sends each unexpected error once, without the query string, and leaves failed requests out', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
    history.replaceState(null, '', '/guest-order/1?key=private');
    TestBed.configureTestingModule({ providers: [ErrorReporter] });
    const reporter = TestBed.inject(ErrorReporter);
    reporter.handleError(new HttpErrorResponse({ status: 500 }));
    reporter.handleError(new Error('Broken')); reporter.handleError(new Error('Broken'));
    expect(send).toHaveBeenCalledTimes(1);
    const body = JSON.parse(send.mock.calls[0][1]!.body as string);
    expect(body.message).toBe('Broken');
    expect(body.url).not.toContain('private');
    vi.restoreAllMocks();
  });
});
