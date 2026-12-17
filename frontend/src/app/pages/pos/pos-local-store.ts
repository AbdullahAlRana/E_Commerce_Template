import { Injectable } from '@angular/core';
import { Product } from '../../core/models';

export interface PosSaleLine { productId: string; name: string; image?: string; unitPrice: number; quantity: number; }
export interface PosSaleRecord {
  transactionId: string;
  recordedAt: string;
  items: PosSaleLine[];
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  paymentMethod: 'cash' | 'card';
  discountAmount: number;
  total: number;
  tax: number;
  state: 'queued' | 'synced' | 'needs-review';
  orderNumber?: string;
  loyaltyPointsEarned?: number;
  error?: string;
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

/** IndexedDB persists the sellable catalog and unsynced receipts across reloads and network loss. */
@Injectable({ providedIn: 'root' })
export class PosLocalStore {
  private dbPromise?: Promise<IDBDatabase>;

  private db() {
    if (!('indexedDB' in globalThis)) return Promise.reject(new Error('This browser does not support offline POS storage.'));
    return this.dbPromise ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('everyday-pos', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('products')) db.createObjectStore('products', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sales')) db.createObjectStore('sales', { keyPath: 'transactionId' });
        if (!db.objectStoreNames.contains('memberships')) db.createObjectStore('memberships', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not open offline POS storage.'));
      req.onblocked = () => reject(new Error('Close other store tabs to update the offline POS database.'));
    });
  }

  private request<T>(store: string, mode: IDBTransactionMode, action: (objectStore: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return this.db().then(db => new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = action(tx.objectStore(store));
      let result: T;
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => reject(req.error ?? new Error('Offline POS storage failed.'));
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('Offline POS storage failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Offline POS storage was interrupted.'));
    }));
  }

  async cacheProducts(products: Product[]) {
    const db = await this.db();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('products', 'readwrite');
      const store = tx.objectStore('products');
      for (const product of products) store.put(product);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not cache the catalog for offline sales.'));
      tx.onabort = () => reject(tx.error ?? new Error('Catalog cache was interrupted.'));
    });
  }
  getProducts() { return this.request<Product[]>('products', 'readonly', s => s.getAll()); }
  getSales() { return this.request<PosSaleRecord[]>('sales', 'readonly', s => s.getAll()); }
  saveSale(sale: PosSaleRecord) { return this.request<IDBValidKey>('sales', 'readwrite', s => s.put(sale)); }
  getMembership(key: string) { return this.request<(PosMembershipRecord & { key: string }) | undefined>('memberships', 'readonly', s => s.get(key)); }
  cacheMembership(membership: PosMembershipRecord, contacts: string[]) {
    return this.db().then(db => new Promise<void>((resolve, reject) => {
      const tx = db.transaction('memberships', 'readwrite');
      for (const key of contacts.filter(Boolean)) tx.objectStore('memberships').put({ ...membership, key, cachedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not cache the membership lookup.'));
      tx.onabort = () => reject(tx.error ?? new Error('Membership cache update was interrupted.'));
    }));
  }
}
