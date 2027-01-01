import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class UploadService {
  private base = `${environment.apiUrl}/upload`;
  constructor(private http: HttpClient) {}
  /** Uploads an image and returns its address on this site (/uploads/…; in development proxy.conf.json passes it to the API). */
  image(file: File): Observable<string> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<{ url: string }>(this.base, body).pipe(map(r => r.url));
  }
}
