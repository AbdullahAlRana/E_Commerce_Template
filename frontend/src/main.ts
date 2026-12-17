import 'zone.js';
import { DEFAULT_CURRENCY_CODE, LOCALE_ID, isDevMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { INITIAL_STORE_SETTINGS, preloadStoreSettings } from './app/core/services/store-settings.service';
import { registerLocale, resolveLanguage } from './app/core/i18n/languages';
import { loadTranslations } from './app/core/i18n/translations';

async function start() {
  const settings = await preloadStoreSettings();
  const language = resolveLanguage(settings.language);
  await Promise.all([registerLocale(language.code), loadTranslations(language.code)]);
  await bootstrapApplication(App, {
    ...appConfig,
    providers: [
      ...appConfig.providers,
      { provide: INITIAL_STORE_SETTINGS, useValue: settings },
      { provide: LOCALE_ID, useValue: language.code },
      { provide: DEFAULT_CURRENCY_CODE, useValue: settings.currency }
    ]
  });
  if (!isDevMode() && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(err => console.warn('Offline app shell could not be installed.', err));
  }
}

start().catch(err => console.error(err));
