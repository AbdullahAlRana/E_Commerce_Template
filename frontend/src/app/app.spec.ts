import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';

describe('Store shell', () => {
  beforeEach(async () => { localStorage.clear(); await TestBed.configureTestingModule({ imports: [App], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] }).compileComponents(); });

  it('offers sign-in, search and the bag to a visitor', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).match(r => r.url.endsWith('/categories/tree')).forEach(r => r.flush([]));
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('.account-link')?.getAttribute('href')).toBe('/login');
    expect(page.querySelector('.bag-link')?.getAttribute('aria-label')).toContain('0 items');
    expect(page.querySelector('app-global-search input')).toBeTruthy();
    expect(page.textContent).not.toContain('Studio');
  });
});
