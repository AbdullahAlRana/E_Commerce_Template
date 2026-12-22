import { Injectable, LOCALE_ID, inject, signal, computed } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { LANGUAGES, LANGUAGE_OVERRIDE_KEY, Language } from './languages';
import { TRANSLATIONS } from './translations';

@Injectable({ providedIn: 'root' })
export class I18nService {
  private doc = inject(DOCUMENT);
  readonly languages = LANGUAGES;
  readonly lang = signal<Language>(LANGUAGES.find(l => l.code === inject(LOCALE_ID)) ?? LANGUAGES[0]);
  readonly dir = computed(() => this.lang().dir);

  constructor() {
    this.doc.documentElement.lang = this.lang().code;
    this.doc.documentElement.dir = this.lang().dir;
  }

  /** Translate a key; `{name}` placeholders are filled from params. Falls back to English, then to the key. */
  t(key: string, params?: Record<string, string | number>): string {
    let text = TRANSLATIONS[this.lang().code]?.[key] ?? TRANSLATIONS['en']?.[key] ?? key;
    if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
    return text;
  }

  /** Translate a known English label under a key prefix (e.g. admin nav titles); unknown labels are shown as-is. */
  label(text: string, prefix = 'admin.'): string {
    const key = prefix + text;
    return TRANSLATIONS[this.lang().code]?.[key] ?? TRANSLATIONS['en']?.[key] ?? text;
  }

  /** Switch this device's language. Reloads so dates, numbers and currency formats use the new locale too. */
  useOnThisDevice(code: string | null) {
    if (code) localStorage.setItem(LANGUAGE_OVERRIDE_KEY, code); else localStorage.removeItem(LANGUAGE_OVERRIDE_KEY);
    location.reload();
  }
  get deviceOverride() { return typeof localStorage === 'undefined' ? null : localStorage.getItem(LANGUAGE_OVERRIDE_KEY); }
}
