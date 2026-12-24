import { TestBed } from '@angular/core/testing';
import { shirt } from '../../../testing';
import { VariantEditorComponent, optionsOf, optionsProblem } from './variant-editor.component';

describe('Options of a product', () => {
  const open = () => { const f = TestBed.createComponent(VariantEditorComponent); f.componentRef.setInput('options', optionsOf(shirt())); f.detectChanges(); return f.componentInstance; };
  const rows = (c: VariantEditorComponent) => c.options()!.variants.map(v => [v.option1, v.option2, v.stockQuantity, !!v.id]);

  it('adds a choice without touching the others', () => {
    const c = open(); expect(c.text1()).toBe('S, L');
    c.text1.set('S, M, L, m'); c.build();
    expect(rows(c)).toEqual([['S', '', 3, true], ['M', '', 0, false], ['L', '', 2, true]]);
  });
  it('makes every combination, and doesn’t bring back one that was removed', () => {
    const c = open(); c.set({ option2Name: 'Colour' }); c.text2.set('Black, Sand'); c.build();
    expect(rows(c)).toEqual([['S', 'Black', 3, true], ['S', 'Sand', 0, false], ['L', 'Black', 2, true], ['L', 'Sand', 0, false]]);
    c.remove(3); c.text1.set('S, L, XL'); c.build();
    expect(rows(c).map(r => r.slice(0, 2).join(' '))).toEqual(['S Black', 'S Sand', 'L Black', 'XL Black', 'XL Sand']);
  });
  it('explains what is missing', () => {
    const o = optionsOf(shirt())!;
    expect(optionsProblem(o)).toBe('');
    expect(optionsProblem({ ...o, option1Name: ' ' })).toContain('Name the option');
    expect(optionsProblem({ ...o, variants: [{ ...o.variants[0], stockQuantity: null }] })).toContain('stock');
  });
});
