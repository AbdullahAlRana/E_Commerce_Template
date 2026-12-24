import { Injectable } from '@angular/core';
import { Product } from '../../core/models';

export interface PosSaleLine { productId: string; variantId?: string; name: string; image?: string; unitPrice: number; quantity: number; /** Discount on the whole line. */ discountAmount?: number; }
export interface PosPaymentLine { method: 5 | 6; amount: number; tendered?: number | null; reference?: string | null; }
/** Optional fields are missing on receipts saved by earlier versions of the register. */
export interface PosSaleRecord {
  transactionId: string;
  recordedAt: string;
  items: PosSaleLine[];
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  paymentMethod: 'cash' | 'card';
  payments?: PosPaymentLine[];
  discountAmount: number;
  redeemPoints?: number;
  redeemAmount?: number;
  total: number;
  tax: number;
  note?: string;
  shiftId?: string | null;
  cashierId?: string;
  cashierName?: string;
  state: 'queued' | 'synced' | 'needs-review';
  orderId?: string;
  orderNumber?: string;
  loyaltyPointsEarned?: number;
  error?: string;
}

export function paymentsOf(s: PosSaleRecord): PosPaymentLine[] {
  return s.payments?.length ? s.payments : [{ method: s.paymentMethod === 'cash' ? 5 : 6, amount: s.total }];
}

export interface PosMembershipRecord {
  found: boolean;
  memberId?: string;
  name?: string;
  email?: string;
  phone?: string;
  points: number;
  eligibleSpend: number;
  spendToNextPoint: number;
  cachedAt?: string;
  stale?: boolean;
}

/** Synced receipts stay on the device this long; the server keeps them for good. */
const KEEP_SYNCED_DAYS = 30;

/** IndexedDB persists the sellable catalog and unsynced receipts across reloads and network loss. */
@Injectable({ providedIn: 'root' })
export class PosLocalStore {
  private dbPromise?: Promise<IDBDatabase>;

  private db() {
    if (!('indexedDB' in globalThis)) return Promise.reject(new Error('This browser does not support offline POS storage.'));
    return this.dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('everyday-pos', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('products')) db.createObjectStore('products', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sales')) db.createObjectStore('sales', { keyPath: 'transactionId' });
        if (!db.objectStoreNames.contains('memberships')) db.createObjectStore('memberships', { keyPath: 'key' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const drop = () => { this.dbPromise = undefined; };
        db.onversionchange = () => { db.close(); drop(); };
        db.onclose = drop;
        resolve(db);
      };
      req.onerror = () => reject(req.error ?? new Error('Could not open offline POS storage.'));
      req.onblocked = () => reject(new Error('Close other store tabs to update the offline POS database.'));
    }).catch(e => { this.dbPromise = undefined; throw e; });
  }

  private async write(store: string, message: string, action: (objectStore: IDBObjectStore) => void) {
    const db = await this.db();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(message));
      tx.onabort = () => reject(tx.error ?? new Error(message));
      action(tx.objectStore(store));
    });
  }
  private async read<T>(store: string, action: (objectStore: IDBObjectStore) => IDBRequest<T>) {
    const db = await this.db();
    return new Promise<T>((resolve, reject) => {
      const req = action(db.transaction(store, 'readonly').objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Offline POS storage failed.'));
    });
  }

  /** Replaces the cached catalog, so products removed from the store also disappear from the register. */
  replaceProducts(products: Product[]) { return this.write('products', 'Could not cache the catalog for offline sales.', s => { s.clear(); for (const p of products) s.put(p); }); }
  getProducts() { return this.read<Product[]>('products', s => s.getAll()); }
  getSales() { return this.read<PosSaleRecord[]>('sales', s => s.getAll()); }
  saveSale(sale: PosSaleRecord) { return this.write('sales', 'The sale could not be saved on this device.', s => { s.put(sale); }); }
  async pruneSales() {
    const cutoff = new Date(Date.now() - KEEP_SYNCED_DAYS * 86_400_000).toISOString();
    const old = (await this.getSales()).filter(s => s.state === 'synced' && s.recordedAt < cutoff);
    if (old.length) await this.write('sales', 'Old receipts could not be removed.', s => { for (const o of old) s.delete(o.transactionId); });
  }
  getMembership(key: string) { return this.read<(PosMembershipRecord & { key: string }) | undefined>('memberships', s => s.get(key)); }
  cacheMembership(membership: PosMembershipRecord, contacts: string[]) {
    return this.write('memberships', 'Could not cache the membership lookup.', s => {
      for (const key of contacts.filter(Boolean)) s.put({ ...membership, key, cachedAt: new Date().toISOString() });
    });
  }
}
