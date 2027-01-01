import { DEFAULT_STORE_SETTINGS } from './app/core/services/store-settings.service';
import { CategoryNode } from './app/core/models';
import { llmsText } from './server.llms';

describe('What AI assistants read about the store', () => {
  const node = (name: string, totalProductCount: number, children: CategoryNode[] = []) => ({ id: '19e41ee3-0000-0000-0000-000000000000', name, totalProductCount, children }) as unknown as CategoryNode;
  const text = (settings = {}) => llmsText({ ...DEFAULT_STORE_SETTINGS, storeName: 'Tom & Co', ...settings }, [node('Home', 3, [node('Lamps', 1), node('Empty', 0)])], 'https://shop.test');

  it('names the store, its categories and where everything is', () => {
    expect(text()).toMatch(/^# Tom & Co\n\n> /);
    expect(text()).toContain('- [Home](https://shop.test/category/home-19e41ee3): 3 products\n  - [Lamps](https://shop.test/category/lamps-19e41ee3): 1 product\n');
    expect(text()).toContain('https://shop.test/products.md');
    expect(text()).not.toContain('Empty');
  });
  it('fills every blank, and leaves out contact details the store has not given', () => {
    expect(text()).not.toMatch(/\{\w+\}|undefined|null|Phone:/);
    expect(text({ supportPhone: '+880 1711-111111', supportEmail: 'help@shop.test' })).toMatch(/- Email: help@shop\.test\n- Phone: \+880 1711-111111/);
  });
});
