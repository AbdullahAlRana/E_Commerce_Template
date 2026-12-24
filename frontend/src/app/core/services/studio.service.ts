import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { Order, PagedResult } from '../models';

export interface StockMovement { id: string; at: string; productId: string; product: string; option?: string | null; change: number; balance: number; reason: number; reference?: string | null; note?: string | null; by?: string | null; }
export interface LowStock { productId: string; variantId?: string | null; name: string; sku: string; stock: number; threshold: number; onOrder: number; sold30: number; cost?: number | null; }
export interface Supplier { id: string; name: string; contactName?: string | null; phone?: string | null; email?: string | null; notes?: string | null; }
export interface PurchaseLine { id: string; productId: string; variantId?: string | null; name: string; quantity: number; received: number; unitCost: number; }
export interface PurchaseOrder { id: string; number: string; supplierId: string; supplier: string; status: number; expectedAt?: string | null; note?: string | null; createdAt: string; total: number; items: PurchaseLine[]; }
export interface PurchaseRequest { supplierId: string; expectedAt: string | null; note: string | null; items: { productId: string; variantId?: string | null; quantity: number; unitCost: number }[]; }
export interface DeliveryZone { id: string; name: string; areas: string; fee: number; freeAbove?: number | null; minDays: number; maxDays: number; sortOrder: number; isActive: boolean; }
export interface ImportResult { applied: boolean; created: number; updated: number; unchanged: number; problems: { line: number; sku?: string | null; message: string }[]; newCategories: string[]; newBrands: string[]; }
export interface Campaign { id: string; subject: string; body: string; status: number; sendAt?: string | null; finishedAt?: string | null; createdAt: string; recipients: number; sent: number; failed: number; }
export interface SalesReport {
  from: string; to: string; otherRefunds: number;
  totals: { orders: number; units: number; revenue: number; cost: number; revenueWithCost: number; unitsWithoutCost: number };
  days: { day: string; revenue: number; profit: number }[]; products: { productId: string; name: string; units: number; revenue: number; cost?: number | null }[];
  customers: { new: number; returning: number; newRevenue: number; returningRevenue: number };
  coupons: { code: string; orders: number; newCustomers: number; discount: number; revenue: number }[];
}
export interface ActivityEntry { id: number; createdAt: string; userId: string; userName: string; area: string; action: string; targetId?: string | null; details?: string | null; statusCode: number; ipAddress?: string | null; }
export interface ErrorEntry { id: number; source: string; message: string; detail?: string | null; url?: string | null; count: number; firstSeenAt: string; lastSeenAt: string; resolvedAt?: string | null; }

const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Record<string, string | number | boolean>;

/** Back-office calls: stock, delivery areas, newsletters, reports and the store's own records. */
@Injectable({ providedIn: 'root' })
export class StudioService {
  private http = inject(HttpClient);
  private api = environment.apiUrl;

  movements(p: { page: number; pageSize: number; productId?: string; reason?: number | null }) { return this.http.get<PagedResult<StockMovement>>(`${this.api}/inventory/movements`, { params: clean(p) }); }
  low() { return this.http.get<LowStock[]>(`${this.api}/inventory/low`); }
  adjust(body: { productId: string; variantId?: string | null; change: number; reason: number; note: string | null }) { return this.http.post<void>(`${this.api}/inventory/adjust`, body); }
  suppliers() { return this.http.get<Supplier[]>(`${this.api}/inventory/suppliers`); }
  saveSupplier(s: Supplier) { const { id, ...body } = s, url = `${this.api}/inventory/suppliers`; return id ? this.http.put<Supplier>(`${url}/${id}`, { id, ...body }) : this.http.post<Supplier>(url, { id: '00000000-0000-0000-0000-000000000000', ...body }); }
  deleteSupplier(id: string) { return this.http.delete<void>(`${this.api}/inventory/suppliers/${id}`); }
  purchases(p: { page: number; pageSize: number; status?: number | null }) { return this.http.get<PagedResult<PurchaseOrder>>(`${this.api}/inventory/purchase-orders`, { params: clean(p) }); }
  savePurchase(id: string | null, body: PurchaseRequest) { const url = `${this.api}/inventory/purchase-orders`; return id ? this.http.put<PurchaseOrder>(`${url}/${id}`, body) : this.http.post<PurchaseOrder>(url, body); }
  purchaseStatus(id: string, status: number) { return this.http.put<PurchaseOrder>(`${this.api}/inventory/purchase-orders/${id}/status`, null, { params: { status } }); }
  receive(id: string, lines: { itemId: string; quantity: number }[], updateCost: boolean) { return this.http.post<PurchaseOrder>(`${this.api}/inventory/purchase-orders/${id}/receive`, { lines, updateCost }); }

  zones() { return this.http.get<DeliveryZone[]>(`${this.api}/delivery-zones`); }
  saveZone(z: DeliveryZone) { return z.id ? this.http.put<DeliveryZone>(`${this.api}/delivery-zones/${z.id}`, z) : this.http.post<DeliveryZone>(`${this.api}/delivery-zones`, { ...z, id: undefined }); }
  deleteZone(id: string) { return this.http.delete<void>(`${this.api}/delivery-zones/${id}`); }

  importProducts(file: File, apply: boolean, createMissing: boolean) { const body = new FormData(); body.append('file', file); return this.http.post<ImportResult>(`${this.api}/products/import`, body, { params: { apply, createMissing } }); }

  courier() { return this.http.get<{ name: string | null }>(`${this.api}/orders/courier`); }
  sendToCourier(orderId: string) { return this.http.post<Order>(`${this.api}/orders/${orderId}/courier`, {}); }

  campaigns() { return this.http.get<{ readers: number; items: Campaign[] }>(`${this.api}/campaigns`); }
  saveCampaign(id: string | null, body: { subject: string; body: string }) { return id ? this.http.put<{ id: string }>(`${this.api}/campaigns/${id}`, body) : this.http.post<{ id: string }>(`${this.api}/campaigns`, body); }
  deleteCampaign(id: string) { return this.http.delete<void>(`${this.api}/campaigns/${id}`); }
  testCampaign(id: string) { return this.http.post<{ message: string }>(`${this.api}/campaigns/${id}/test`, {}); }
  scheduleCampaign(id: string, at: string | null) { return this.http.post<void>(`${this.api}/campaigns/${id}/schedule`, { at }); }
  cancelCampaign(id: string) { return this.http.post<void>(`${this.api}/campaigns/${id}/cancel`, {}); }

  sales(from: string, to: string) { return this.http.get<SalesReport>(`${this.api}/reports/sales`, { params: { from, to } }); }
  activity(p: { page: number; pageSize: number; area?: string; search?: string; userId?: string }) { return this.http.get<PagedResult<ActivityEntry>>(`${this.api}/system/activity`, { params: clean(p) }); }
  errors(resolved: boolean) { return this.http.get<ErrorEntry[]>(`${this.api}/system/errors`, { params: { resolved } }); }
  resolveError(id: number) { return this.http.post<void>(`${this.api}/system/errors/${id}/resolve`, {}); }

  setPermissions(userId: string, permissions: string[]) { return this.http.put<void>(`${this.api}/users/${userId}/permissions`, { permissions }); }
  resetTwoStep(userId: string) { return this.http.post<void>(`${this.api}/users/${userId}/two-step/reset`, {}); }
}
