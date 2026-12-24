import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { AccountService, TwoStepResult } from '../../core/services/account.service';
import { AuthService } from '../../core/services/auth.service';
import { saveFile } from '../../shared/save-file';
import { ToastService } from '../admin/ui/feedback';
import { IconComponent } from '../admin/ui/icon.component';

type Step = 'idle' | 'password' | 'scan' | 'codes' | 'new-codes' | 'off';

/** Turns on sign-in with a code from an authenticator app. */
@Component({
  selector: 'app-two-step', standalone: true, imports: [FormsModule, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card section-card" id="two-step">
      <h2>Two-step sign-in</h2>
      <p class="section-lead">After your password you also type a code from an app on your phone, so a stolen password isn’t enough to get in.</p>
      @if (status(); as s) {
        @if (s.required && !s.enabled) { <p class="notice notice-danger" role="alert"><s-icon name="shield" [size]="17" /><span>Your store requires this for staff. Until it is on, you can’t open the Studio or the POS.</span></p> }
        @switch (step()) {
          @case ('idle') {
            <div class="row-split"><span><strong>Authenticator app</strong><span class="sub">{{ s.enabled ? s.recoveryCodesLeft + ' recovery codes left' : 'Google Authenticator, Microsoft Authenticator, 1Password and others' }}</span></span>
              @if (s.enabled) { <span class="page-actions"><button type="button" class="btn btn-ghost" (click)="go('new-codes')">New recovery codes</button>@if (!s.required) { <button type="button" class="btn btn-ghost danger" (click)="go('off')">Turn off</button> }</span> }
              @else { <button type="button" class="btn btn-primary" (click)="go('password')" [disabled]="!hasPassword()">Turn on</button> }</div>
            @if (!hasPassword()) { <p class="field-hint">Set a password first. The code is asked for together with it.</p> }
          }
          @case ('password') {
            <form class="form" (ngSubmit)="setUp()"><div class="field"><label for="ts-p">Your password</label><input id="ts-p" class="input" type="password" name="p" autocomplete="current-password" [ngModel]="password()" (ngModelChange)="password.set($event)" /></div>
              <div class="panel-actions"><button type="button" class="btn btn-ghost" (click)="go('idle')">Cancel</button><button type="submit" class="btn btn-primary" [disabled]="busy() || !password()">Continue</button></div></form>
          }
          @case ('scan') {
            <form class="form" (ngSubmit)="enable()">
              <div class="scan"><div class="qr" role="img" aria-label="Code to scan with your authenticator app" [innerHTML]="qr()"></div><div><p><strong>1. Scan this with your app</strong></p><p class="sub">Can’t scan it? Type this key instead:</p><p class="mono key">{{ key() }}</p></div></div>
              <div class="field"><label for="ts-c">2. Type the 6 digits it shows</label><input id="ts-c" class="input" name="c" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" [ngModel]="code()" (ngModelChange)="code.set($event)" /></div>
              <div class="panel-actions"><button type="button" class="btn btn-ghost" (click)="go('idle')">Cancel</button><button type="submit" class="btn btn-primary" [disabled]="busy() || code().trim().length < 6">Turn on</button></div></form>
          }
          @case ('codes') {
            <p><strong>Keep these recovery codes somewhere safe.</strong> Each one works once, for when you don’t have your phone. They aren’t shown again.</p>
            <ul class="codes mono">@for (c of codes(); track c) { <li>{{ c }}</li> }</ul>
            <div class="panel-actions"><button type="button" class="btn btn-ghost" (click)="copy()"><s-icon name="copy" [size]="15" />Copy</button><button type="button" class="btn btn-ghost" (click)="download()"><s-icon name="arrowDown" [size]="15" />Download</button><button type="button" class="btn btn-primary" (click)="go('idle')">I saved them</button></div>
          }
          @default {
            <form class="form" (ngSubmit)="confirm()">
              @if (step() === 'off') { <div class="field"><label for="ts-p2">Your password</label><input id="ts-p2" class="input" type="password" name="p" autocomplete="current-password" [ngModel]="password()" (ngModelChange)="password.set($event)" /></div> }
              <div class="field"><label for="ts-c2">Code from your app, or a recovery code</label><input id="ts-c2" class="input" name="c" autocomplete="one-time-code" maxlength="24" [ngModel]="code()" (ngModelChange)="code.set($event)" /></div>
              <div class="panel-actions"><button type="button" class="btn btn-ghost" (click)="go('idle')">Cancel</button><button type="submit" class="btn btn-primary" [disabled]="busy() || !code().trim() || (step() === 'off' && !password())">{{ step() === 'off' ? 'Turn off two-step sign-in' : 'Make new codes' }}</button></div></form>
          }
        }
      }
    </section>`,
  styles: `.scan { display: flex; flex-wrap: wrap; align-items: center; gap: 20px; margin-bottom: 14px; } .scan p { margin: 0 0 6px; } .qr { width: 176px; padding: 8px; border-radius: 10px; background: #fff; } .key { font-size: 14px; overflow-wrap: anywhere; } .codes { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; margin: 12px 0; padding: 0; list-style: none; } .codes li { padding: 9px 12px; border: 1px solid var(--s-border); border-radius: 8px; text-align: center; }`
})
export class TwoStepComponent {
  hasPassword = input(false);
  private api = inject(AccountService); private auth = inject(AuthService); private toast = inject(ToastService); private sanitizer = inject(DomSanitizer);
  status = signal<{ enabled: boolean; recoveryCodesLeft: number; required: boolean } | null>(null);
  step = signal<Step>('idle'); password = signal(''); code = signal(''); key = signal(''); private svg = signal(''); codes = signal<string[]>([]); busy = signal(false);
  /** Drawn by our own API, from nothing but the key. */
  qr = computed(() => this.sanitizer.bypassSecurityTrustHtml(this.svg()));
  constructor() { this.load(); }
  private load() { this.api.twoStep().subscribe({ next: s => this.status.set(s), error: () => undefined }); }
  go(step: Step) { this.step.set(step); this.password.set(''); this.code.set(''); if (step === 'idle') { this.codes.set([]); this.key.set(''); this.svg.set(''); this.load(); } }
  private fail = (e: unknown) => { this.busy.set(false); this.code.set(''); this.toast.error(e); };
  setUp() { this.busy.set(true); this.api.setUpTwoStep(this.password()).subscribe({ next: r => { this.busy.set(false); this.key.set(r.key); this.svg.set(r.qr); this.go('scan'); }, error: this.fail }); }
  private show = (r: TwoStepResult) => { this.busy.set(false); this.go('codes'); this.codes.set(r.recoveryCodes); };
  enable() { this.busy.set(true); this.api.enableTwoStep(this.code().trim()).subscribe({ next: r => { this.show(r); this.toast.success('Two-step sign-in is on. Your other devices were signed out.'); }, error: this.fail }); }
  confirm() {
    this.busy.set(true);
    if (this.step() === 'off') this.api.disableTwoStep(this.code().trim(), this.password()).subscribe({ next: () => { this.busy.set(false); this.go('idle'); this.toast.success('Two-step sign-in is off.'); }, error: this.fail });
    else this.api.newRecoveryCodes(this.code().trim()).subscribe({ next: this.show, error: this.fail });
  }
  copy() { navigator.clipboard?.writeText(this.codes().join('\n')).then(() => this.toast.success('Copied.')); }
  download() { saveFile(new Blob([`Recovery codes for ${this.auth.user()?.email ?? 'your account'}\nEach code works once.\n\n${this.codes().join('\n')}\n`], { type: 'text/plain' }), 'recovery-codes.txt'); }
}
