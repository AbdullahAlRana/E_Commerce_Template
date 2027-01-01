import { SITE } from '../../core/site.config';
import { CURRENCIES, StoreSettings, contactOf, moneyText } from '../../core/services/store-settings.service';

export interface InfoSection { heading?: string; body: string[]; }
export interface InfoPage { eyebrow: string; title: string; intro: string; sections: InfoSection[]; faq?: { q: string; a: string }[]; legal?: boolean; }

const s = SITE;
const updated = 'December 2026';

/**
 * Help and policy pages linked from the footer. Plain text keeps them easy to edit.
 * The legal pages are a starting point: have them reviewed for your business and region before launch.
 * Delivery amounts, the currency name and contact details are filled in from Studio → Settings at render time
 * ({freeDeliveryNote}, {deliveryCosts}, {currencyName}; for how to reach you {at}, {orCall}, {storeName}) by fillInfo below.
 */
export const INFO_PAGES: Record<string, InfoPage> = {
  'help/shipping': {
    eyebrow: 'Help', title: 'Delivery', intro: 'Orders ship within 1–2 business days with tracking.{freeDeliveryNote}',
    sections: [
      { heading: 'Costs', body: ['{deliveryCosts}', 'The delivery cost is shown at checkout before you pay.'] },
      { heading: 'When it arrives', body: ['We pack and dispatch orders within 1–2 business days. Most deliveries arrive 2–5 business days after dispatch.', 'You’ll get an email when your order ships, and you can follow its progress any time under Account › Orders.'] },
      { heading: 'Something wrong?', body: [`If your parcel is late, damaged or missing items, contact us {at} with your order number and we’ll put it right.`] }
    ]
  },
  'help/returns': {
    eyebrow: 'Help', title: 'Returns & refunds', intro: `Not quite right? Return unused items within ${s.returnDays} days of delivery for a full refund.`,
    sections: [
      { heading: 'What can be returned', body: [`Items that are unused, in their original condition and packaging, within ${s.returnDays} days of delivery.`, 'For hygiene reasons, some personal-care items can only be returned if unopened.'] },
      { heading: 'How to return', body: [`Open the order under Account › Orders and choose the items to send back. We’ll confirm and arrange the next step.`, `Ordered without an account? Write to us {at} with your order number and the items you’d like to return.`, 'Pack items securely; we recommend a tracked service for your return.'] },
      { heading: 'Refunds', body: ['Once your return arrives and is checked, we refund your original payment method. Refunds usually appear within 5–10 business days, depending on your bank.', 'If an item arrived damaged or faulty, we cover the return cost.'] }
    ]
  },
  'help/faq': {
    eyebrow: 'Help', title: 'Frequently asked questions', intro: 'Quick answers to the questions we hear most.',
    sections: [],
    faq: [
      { q: 'How do I track my order?', a: 'Open Track an order at the bottom of any page and enter your order number and email, or sign in and open Account › Orders. You’ll see its progress from confirmed to delivered, and we email you when it ships.' },
      { q: 'Can I change or cancel my order?', a: `Until we start packing, you can cancel an unpaid order yourself: open it under Account › Orders and choose Cancel order. To change an order, or if the button isn’t there, contact us {at}.` },
      { q: 'Which payment methods do you accept?', a: `${s.payments.join(', ')}. Checkout shows every way to pay that is available right now.` },
      { q: 'Do I need an account to shop?', a: 'No. You can check out with just your email address; we send you a private link to follow your order. With an account you also keep your order history, saved addresses and wishlist.' },
      { q: 'How do coupon codes work?', a: 'Enter your code at checkout and press Apply. Codes aren’t case-sensitive. Some have a minimum order amount or an end date.' },
      { q: 'How do I return something?', a: `See Returns & refunds. In short: unused items within ${s.returnDays} days, refunded to your original payment method.` },
      { q: 'How do I delete my account or download my data?', a: 'Go to Account › Privacy & data. You can download everything we store about you, or delete your account.' }
    ]
  },
  'help/accessibility': {
    eyebrow: 'Help', title: 'Accessibility', intro: 'We want everyone to be able to browse and buy from us comfortably.',
    sections: [
      { heading: 'What we do', body: ['The site works with a keyboard, supports screen readers, respects reduced-motion settings and uses readable contrast.', 'Press “/” anywhere to jump to search.'] },
      { heading: 'Tell us', body: [`If something is hard to use, contact us {at}{orCall}. We’ll help you complete your order and fix the problem.`] }
    ]
  },
  'legal/privacy': {
    eyebrow: 'Legal', title: 'Privacy policy', intro: `How {storeName} collects, uses and protects your personal information. Last updated ${updated}.`, legal: true,
    sections: [
      { heading: 'What we collect', body: ['Account details: your name, email address, phone number and how you sign in.', 'Orders: the items you buy, delivery addresses and the payment method used. Card numbers are handled by our payment providers and never stored by us.', 'Saved items: your bag, wishlist, addresses and reviews.', 'Product page visits and bag adds, to see which products are popular. Visits use a random ID that changes every day and isn’t linked to your account. We delete them after 90 days.', 'Basic technical data such as your browser type, used to keep the site secure and working.'] },
      { heading: 'How we use it', body: ['To process and deliver your orders, provide customer support and send service emails (order confirmations, delivery updates, password resets).', 'To send marketing emails only if you’ve opted in. Every marketing email has a one-click unsubscribe link.', 'To prevent fraud and keep accounts secure.'] },
      { heading: 'Sharing', body: ['We share information only with providers that help us run the store (payment processing, delivery, email), and only what they need to do their job. We don’t sell your personal information.'] },
      { heading: 'Your choices', body: ['You can update your details, download your data or delete your account at any time under Account › Privacy & data.', `For any other request, contact us {at}.`] },
      { heading: 'Retention', body: ['We keep account data while your account is open. Order records are kept as required for tax and accounting, without your name after you delete your account.'] }
    ]
  },
  'legal/terms': {
    eyebrow: 'Legal', title: 'Terms of service', intro: `The terms that apply when you use this site and buy from {storeName}. Last updated ${updated}.`, legal: true,
    sections: [
      { heading: 'Orders', body: ['Placing an order is an offer to buy. A contract is formed when we confirm your order. We may decline or cancel an order, for example if an item is out of stock or mispriced; if so, we refund any payment in full.'] },
      { heading: 'Prices and payment', body: ['Prices are shown in {currencyName}. Taxes and delivery are calculated at checkout before you pay. Coupon codes can’t be exchanged for cash and may have conditions.'] },
      { heading: 'Delivery and returns', body: ['Delivery and returns are covered by our Delivery and Returns & refunds pages, which form part of these terms.'] },
      { heading: 'Your account', body: ['Keep your sign-in details secure. You’re responsible for activity on your account. We may suspend accounts that are used fraudulently or abusively.'] },
      { heading: 'Reviews', body: ['Reviews must be honest and relevant. We may remove reviews that are abusive, misleading or unrelated to the product.'] },
      { heading: 'Contact', body: [`Questions about these terms? Contact us {at}.`] }
    ]
  },
  'legal/cookies': {
    eyebrow: 'Legal', title: 'Cookies & local storage', intro: `What we store in your browser and why. Last updated ${updated}.`, legal: true,
    sections: [
      { heading: 'Essential', body: ['Your sign-in session and your guest bag (kept for up to 30 days) so the store works as you browse. These are needed for the site to function.'] },
      { heading: 'Preferences', body: ['Recently viewed products and recent searches, kept only in your browser to make browsing easier. You can clear them from the product page or the search box.'] },
      { heading: 'Analytics and advertising', body: ['We keep a random visitor ID in your browser’s local storage to count product page visits and show how many people are viewing a product. It changes every day and isn’t linked to your name or account.', 'We don’t use third-party advertising cookies.'] }
    ]
  },
  'legal/credits': {
    eyebrow: 'Legal', title: 'Photo credits', intro: 'Some of the product photos and descriptions in this store come from an open collection.',
    sections: [
      { heading: 'Amazon Berkeley Objects', body: ['Photos and product details from the Amazon Berkeley Objects (ABO) Dataset, © Amazon.com, used under the Creative Commons Attribution 4.0 International licence (creativecommons.org/licenses/by/4.0). The collection is at amazon-berkeley-objects.s3.amazonaws.com.', 'We resized the photos, and shortened and edited the names and descriptions. Amazon doesn’t endorse this store.'] }
    ]
  }
};

/** The copy with the blanks filled in from Studio → Settings. */
export function fillInfo(text: string, s: StoreSettings, locale: string): string {
  const money = (v: number) => moneyText(v, s.currency, locale);
  const c = contactOf(s);
  const free = s.freeShippingThreshold != null && !s.deliveryByArea ? money(s.freeShippingThreshold) : '';
  const blanks: Record<string, string> = {
    at: c.email ? `at ${c.email}` : 'from the Contact us page',
    orCall: c.phone ? ` or call ${c.phone}` : '',
    storeName: c.name,
    currencyName: CURRENCIES.find(x => x.code === s.currency.toUpperCase())?.name ?? s.currency,
    freeDeliveryNote: free ? ` Delivery is free on orders over ${free}.` : '',
    deliveryCosts: s.deliveryByArea ? 'What delivery costs depends on your area. Enter your address at checkout to see the price and the expected date before you order.'
      : free ? `Orders over ${free} ship free. Otherwise, standard delivery is a flat ${money(s.shippingFlatRate)}.`
      : `Standard delivery is a flat ${money(s.shippingFlatRate)} on every order.`
  };
  return text.replace(/\{(\w+)\}/g, (all, name) => blanks[name] ?? all);
}
