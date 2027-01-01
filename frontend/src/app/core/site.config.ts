/**
 * Store details that rarely change, in one place.
 * Contact details, social links, delivery fees, currency, tax and language live in Studio → Settings instead.
 */
export const SITE = {
  name: 'Everyday',
  tagline: 'Considered essentials for the spaces you live in and the moments you make.',
  returnDays: 30,
  /** From Google Search Console → Settings → Ownership → HTML tag (only the content value). Not needed if you verify by DNS. */
  googleSiteVerification: '',
  /** Shown in the footer and the FAQ. Add the online ones (bKash, Nagad, Cards …) once online payments are switched on. */
  payments: ['Cash on delivery']
};
