import { id, product, shirt } from '../../testing';
import { less, unitsOf } from './pos-units';

describe('What the register sells', () => {
  it('sells each option with its own name, price, stock and barcode', () => {
    expect(unitsOf(shirt()).map(u => [u.id, u.productId, u.name, u.effectivePrice, u.stockQuantity, u.barcode])).toEqual([[id(11), id(1), 'T-shirt (S)', 20, 3, '111'], [id(12), id(1), 'T-shirt (L)', 25, 2, '222']]);
    expect(unitsOf(product()).map(u => [u.id, u.productId, u.variantId])).toEqual([[id(1), id(1), undefined]]);
  });
  it('takes sales that wait to be sent off the right option', () => {
    const left = less(shirt(), new Map([[id(12), 5]]));
    expect([left.stockQuantity, ...left.variants!.map(v => v.stockQuantity)]).toEqual([3, 3, 0]);
    expect(less(product(), new Map([[id(1), 2]])).stockQuantity).toBe(3);
  });
});
