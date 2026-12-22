/**
 * Store details shown in the footer and on the help, contact and legal pages.
 * Edit them here in one place. Leave a social link empty to hide its icon.
 * Delivery fees, currency, tax and language live in Studio → Settings instead.
 */
export const SITE = {
  name: 'Everyday',
  legalName: 'Everyday Shop',
  tagline: 'Considered essentials for the spaces you live in and the moments you make.',
  supportEmail: 'hello@everyday.example',
  supportPhone: '+1 (555) 010-0199',
  supportHours: 'Mon–Fri, 9am–5pm',
  address: '123 Market Street, Springfield',
  returnDays: 30,
  /** From Google Search Console → Settings → Ownership → HTML tag (only the content value). Not needed if you verify by DNS. */
  googleSiteVerification: '',
  social: {
    instagram: '',
    facebook: '',
    pinterest: '',
    tiktok: ''
  } as Record<'instagram' | 'facebook' | 'pinterest' | 'tiktok', string>,
  /** Payment methods offered at checkout (matches the API's PaymentMethod enum). */
  payments: ['Visa', 'Mastercard', 'PayPal', 'Stripe', 'Cash on delivery']
};
