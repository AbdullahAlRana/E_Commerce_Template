import { categoryPath } from './app/shared/category-link';
import { CategoryNode } from './app/core/models';
import { SITE } from './app/core/site.config';
import { StoreSettings, contactOf } from './app/core/services/store-settings.service';
import { INFO_PAGES, fillInfo } from './app/pages/info/info-content';

/** What an AI assistant needs to answer questions about the store, in one short Markdown file (llmstxt.org). */
export function llmsText(settings: StoreSettings, categories: CategoryNode[], site: string): string {
  const fill = (text: string) => fillInfo(text, settings, 'en');
  const page = (key: string) => INFO_PAGES[key];
  const contact = contactOf(settings);
  const line = (label: string, text: string) => text ? [`- ${label}: ${text}`] : [];
  const flat = (text?: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
  const list = (nodes: CategoryNode[], indent = ''): string[] => nodes.filter(c => c.totalProductCount > 0).flatMap(c => {
    const count = `${c.totalProductCount} ${c.totalProductCount === 1 ? 'product' : 'products'}`;
    return [`${indent}- [${flat(c.name)}](${site}${categoryPath(c.id, c.name)}): ${[count, flat(c.description)].filter(Boolean).join('. ')}`, ...list(c.children ?? [], indent + '  ')];
  });
  const body = (key: string) => page(key).sections.flatMap(s => s.body).map(fill).join(' ');
  return [
    `# ${flat(settings.storeName)}`, '',
    `> Online store. ${SITE.tagline}`, '',
    `Prices are in ${settings.currency}. Prices and stock change during the day: the product page is always right.`, '',
    '## Products', '',
    `- [All products](${site}/products.md): every product with its price, stock, options and description, in one file`,
    `- [Shop](${site}/products): the same for people. Search with ${site}/products?search=WORDS`, '',
    '## Categories', '', ...list(categories), '',
    '## Good to know', '',
    ...line('Delivery', body('help/shipping')),
    ...line('Returns', fill(page('help/returns').intro)),
    ...line('Ways to pay', SITE.payments.join(', ')),
    ...line('Email', contact.email), ...line('Phone', contact.phone), ...line('Opening hours', contact.hours), ...line('Address', flat(contact.address)), '',
    '## Questions and answers', '',
    ...(page('help/faq').faq ?? []).flatMap(f => [`### ${f.q}`, '', fill(f.a), '']),
    '## More', '',
    ...['help/shipping', 'help/returns', 'help/faq', 'help/accessibility', 'legal/privacy', 'legal/terms', 'legal/cookies'].map(k => `- [${page(k).title}](${site}/${k})`),
    `- [Contact us](${site}/contact)`, `- [Track an order](${site}/track-order)`, ''
  ].join('\n');
}
