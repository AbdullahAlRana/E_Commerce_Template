import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DeliveryPartner, PagedResult } from '../models';

@Injectable({ providedIn: 'root' })
export class DeliveryPartnerService {
  private base = `${environment.apiUrl}/delivery-partners`;
  constructor(private http: HttpClient) {}
  getAll(params: any = {}): Observable<PagedResult<DeliveryPartner>> { return this.http.get<PagedResult<DeliveryPartner>>(this.base, { params }); }
  get(id: string): Observable<DeliveryPartner> { return this.http.get<DeliveryPartner>(`${this.base}/${id}`); }
  create(data: any): Observable<DeliveryPartner> { return this.http.post<DeliveryPartner>(this.base, data); }
  update(id: string, data: any): Observable<DeliveryPartner> { return this.http.put<DeliveryPartner>(`${this.base}/${id}`, data); }
  delete(id: string): Observable<void> { return this.http.delete<void>(`${this.base}/${id}`); }
}
