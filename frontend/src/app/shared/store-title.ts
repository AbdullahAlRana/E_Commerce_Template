import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { StoreSettingsService } from '../core/services/store-settings.service';

/** Page titles in the route files end with "· Everyday"; visitors see the name from Studio → Settings instead. */
@Injectable({ providedIn: 'root' })
export class StoreTitle extends TitleStrategy {
  private title = inject(Title);
  private settings = inject(StoreSettingsService).settings;
  override updateTitle(page: RouterStateSnapshot) {
    const title = this.buildTitle(page);
    if (title) this.title.setTitle(title.replace(/· Everyday$/, () => `· ${this.settings().storeName || 'Everyday'}`));
  }
}
