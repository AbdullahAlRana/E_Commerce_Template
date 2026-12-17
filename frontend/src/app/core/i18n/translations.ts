/**
 * UI strings by language, one file per language in ./lang. English (lang/en.ts) is the source and
 * fallback: a key missing in another language shows the English text. Only English and the active
 * language are loaded; add a key to lang/en.ts and translate it in the other files.
 */
export type Dict = Record<string, string>;

const loaders: Record<string, () => Promise<{ default: Dict }>> = {
  en: () => import('./lang/en'),
  bn: () => import('./lang/bn'),
  hi: () => import('./lang/hi'),
  ar: () => import('./lang/ar'),
  es: () => import('./lang/es'),
  fr: () => import('./lang/fr')
};

/** Strings for the active language, filled in by loadTranslations() before the app starts. */
export const TRANSLATIONS: Record<string, Dict> = {};

/** Loads English (the fallback) and the active language. */
export async function loadTranslations(code: string) {
  await Promise.all([...new Set(['en', code])].map(async c => {
    const load = loaders[c];
    if (load && !TRANSLATIONS[c]) TRANSLATIONS[c] = (await load()).default;
  }));
}
