import { registerLocaleData } from '@angular/common';

export interface Language { code: string; name: string; native: string; dir: 'ltr' | 'rtl'; }

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', native: 'English', dir: 'ltr' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', dir: 'ltr' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', dir: 'ltr' },
  { code: 'ar', name: 'Arabic', native: 'العربية', dir: 'rtl' },
  { code: 'es', name: 'Spanish', native: 'Español', dir: 'ltr' },
  { code: 'fr', name: 'French', native: 'Français', dir: 'ltr' }
];

/** Per-device override (set from a language picker); otherwise the store default from settings applies. */
export const LANGUAGE_OVERRIDE_KEY = 'app.language';

export function resolveLanguage(storeDefault: string): Language {
  const wanted = (typeof localStorage === 'undefined' ? null : localStorage.getItem(LANGUAGE_OVERRIDE_KEY)) || storeDefault || 'en';
  return LANGUAGES.find(l => l.code === wanted) ?? LANGUAGES[0];
}

const localeLoaders: Record<string, () => Promise<{ default: unknown }>> = {
  bn: () => import('@angular/common/locales/bn'),
  hi: () => import('@angular/common/locales/hi'),
  ar: () => import('@angular/common/locales/ar'),
  es: () => import('@angular/common/locales/es'),
  fr: () => import('@angular/common/locales/fr')
};

/** Loads number/date/currency formats for the active language only (English is built in). */
export async function registerLocale(code: string) {
  const load = localeLoaders[code];
  if (load) registerLocaleData((await load()).default, code);
}
