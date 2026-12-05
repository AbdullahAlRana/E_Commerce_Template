import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class UploadService {
  private base = `${environment.apiUrl}/upload`;
  /** Origin that serves /uploads (the API's). Empty in production, where the API shares the site's origin. */
  private origin = environment.apiUrl.replace(/\/api\/?$/, '');
  constructor(private http: HttpClient) {}
  /** Uploads an image and returns a URL the storefront can load directly. */
  image(file: File): Observable<string> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ url: string }>(this.base, body).pipe(map(r => this.origin + r.url));
  }
}
