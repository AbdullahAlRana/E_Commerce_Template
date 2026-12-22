import { ApplicationConfig, Injectable, inject, mergeApplicationConfig } from '@angular/core';
import { FetchBackend, HttpBackend, HttpEvent, HttpRequest } from '@angular/common/http';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { Observable, timeout } from 'rxjs';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { SITE_URL } from './shared/seo.service';
import { API_URL, PUBLIC_URL } from '../server.config';

/** While rendering on the server, talk to the API directly instead of through the public address. */
@Injectable()
class ServerApiBackend implements HttpBackend {
  private fetch = inject(FetchBackend);
  handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    const url = new URL(req.urlWithParams, PUBLIC_URL);
    const toApi = url.pathname.startsWith('/api/') ? req.clone({ url: API_URL + url.pathname + url.search, params: undefined, setParams: {} }) : req;
    return this.fetch.handle(toApi).pipe(timeout(8000));
  }
}

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    FetchBackend,
    { provide: HttpBackend, useClass: ServerApiBackend },
    { provide: SITE_URL, useValue: PUBLIC_URL }
  ]
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
