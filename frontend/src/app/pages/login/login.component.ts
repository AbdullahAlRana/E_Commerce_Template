import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgFor, NgIf } from '@angular/common';
import { AuthService } from '../../core/services/auth.service';
import { AuthResponse } from '../../core/models';
import { COUNTRY_CALLING_CODES, toE164Phone } from '../../core/country-calling-codes';
import { environment } from '../../../environments/environment';

@Component({ selector: 'app-login', standalone: true, imports: [FormsModule, RouterLink, NgIf, NgFor], template: `
  <div class="auth-wrap"><div class="auth-card surface">
    <span class="eyebrow">Welcome back</span><h1>{{codeStep ? 'Enter your code.' : forgotMode ? 'Reset your password.' : 'Good to see you.'}}</h1><p class="auth-intro">{{codeStep ? 'Open your authenticator app and type the 6 digits. Without your phone, use one of your recovery codes.' : forgotMode ? 'We’ll email you a secure link to choose a new one.' : 'Sign in to pick up right where you left off.'}}</p>
    <ng-container *ngIf="codeStep"><label class="field-label" for="login-code">Code</label><input id="login-code" [(ngModel)]="twoStepCode" type="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="24" class="field auth-field" placeholder="123456" (keyup.enter)="submit()" /><p *ngIf="error" class="error-message" role="alert">{{error}}</p><button (click)="submit()" [disabled]="loading || !twoStepCode.trim()" class="button-primary auth-submit">{{loading ? 'Checking…' : 'Sign in'}}</button><button class="text-action back-action" (click)="codeStep = false; twoStepCode = ''; error = ''">← Back</button></ng-container>
    <ng-container *ngIf="!codeStep"><ng-container *ngIf="forgotMode; else signInOptions"><label class="field-label" for="forgot-email">Email address</label><input id="forgot-email" [(ngModel)]="email" type="email" autocomplete="email" class="field auth-field" placeholder="you@example.com" (keyup.enter)="requestReset()" /><p *ngIf="notice" class="status-message">{{notice}}</p><p *ngIf="error" class="error-message" role="alert">{{error}}</p><button (click)="requestReset()" [disabled]="loading" class="button-primary auth-submit">{{loading ? 'Sending…' : 'Send reset link'}}</button><button class="text-action back-action" (click)="forgotMode = false">← Back to sign in</button></ng-container>
    <ng-template #signInOptions>
      <div *ngIf="methods.phoneLogin" class="login-tabs"><button [class.selected]="loginMode === 'email'" (click)="loginMode = 'email'">Email and password</button><button [class.selected]="loginMode === 'phone'" (click)="loginMode = 'phone'">Phone and code</button></div>
      <ng-container *ngIf="loginMode === 'email'; else phoneLogin"><label class="field-label" for="login-email">Email address</label><input id="login-email" [(ngModel)]="email" type="email" autocomplete="email" placeholder="you@example.com" class="field auth-field" />
        <label class="field-label" for="login-password">Password</label><input id="login-password" [(ngModel)]="password" type="password" autocomplete="current-password" placeholder="Your password" class="field auth-field" (keyup.enter)="submit()" />
        <button class="text-action forgot-link" (click)="forgotMode = true; error = ''; notice = ''">Forgot password?</button>
        <p *ngIf="error" class="error-message" role="alert">{{error}}</p><a *ngIf="verifyEmailRequired" [routerLink]="['/verify-email']" [queryParams]="{email: email, returnUrl: returnUrl}" class="text-action verify-link">Resend verification link</a><button (click)="submit()" [disabled]="loading" class="button-primary auth-submit">{{loading ? 'Signing you in…' : 'Sign in'}} <span *ngIf="!loading">→</span></button>
      </ng-container>
      <ng-template #phoneLogin><label class="field-label" for="phone-login-number">Phone number</label><div class="phone-row"><select class="field country-select" [(ngModel)]="countryCode" aria-label="Country calling code"><option *ngFor="let country of countries" [value]="country.countryCode">{{country.name}} ({{country.dialCode}})</option></select><input id="phone-login-number" [(ngModel)]="phone" type="tel" inputmode="tel" autocomplete="tel-national" class="field" placeholder="Local phone number" /></div>
        <button *ngIf="!phoneCodeSent" class="button-secondary code-button" (click)="requestPhoneCode()" [disabled]="loading">{{loading ? 'Sending code…' : 'Text me a sign-in code'}}</button>
        <ng-container *ngIf="phoneCodeSent"><label class="field-label code-label" for="phone-code">6-digit code</label><input id="phone-code" [(ngModel)]="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="field" placeholder="Enter your code" (keyup.enter)="submitPhoneLogin()" /><button class="text-action resend-code" (click)="requestPhoneCode()" [disabled]="loading">Send a new code</button><button (click)="submitPhoneLogin()" [disabled]="loading" class="button-primary auth-submit">{{loading ? 'Checking code…' : 'Sign in with phone'}}</button></ng-container>
        <p *ngIf="notice" class="status-message phone-notice">{{notice}}</p><p *ngIf="error" class="error-message" role="alert">{{error}}</p>
      </ng-template>
      <div *ngIf="methods.google || methods.facebook" class="social-section"><div class="divider"><span>or continue with</span></div><div class="social-buttons"><button *ngIf="methods.google" class="social-button" (click)="startExternal('google')" [disabled]="loading"><span class="google-mark">G</span>Google</button><button *ngIf="methods.facebook" class="social-button" (click)="startExternal('facebook')" [disabled]="loading"><span class="facebook-mark">f</span>Facebook</button></div><p class="popup-note">Social sign-in opens a secure pop-up window.</p></div>
      <p class="auth-switch">New around here? <a routerLink="/register" [queryParams]="returnUrl ? {returnUrl: returnUrl} : null">Create an account</a></p>
    </ng-template></ng-container>
  </div></div>
  `, styles: [`
    .auth-wrap{min-height:60vh;display:grid;place-items:center;padding:30px 0}.auth-card{width:min(100%,440px);padding:38px}.auth-card h1{font-size:34px;margin:8px 0}.auth-intro{color:var(--muted);font-size:13px;margin-bottom:26px}.auth-field{margin-bottom:16px}.auth-submit{width:100%;margin-top:6px}.auth-switch{text-align:center;color:var(--muted);font-size:12px;margin:20px 0 0}.auth-switch a{color:var(--brand);font-weight:600}.login-tabs{display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid var(--line);margin-bottom:20px}.login-tabs button{border:0;border-bottom:2px solid transparent;background:none;color:var(--muted);padding:10px 5px;font-size:12px}.login-tabs button.selected{color:var(--brand);border-bottom-color:var(--brand);font-weight:700}.text-action{border:0;background:none;color:var(--brand);font-size:12px;padding:8px 0}.forgot-link{display:block;margin-top:-12px;margin-bottom:6px}.back-action{display:block;margin:10px auto 0}.phone-row{display:grid;grid-template-columns:minmax(145px,.9fr) 1.1fr;gap:8px}.country-select{padding-inline:9px}.code-button{width:100%;margin-top:15px}.code-label{margin-top:18px}.resend-code{display:block;margin-left:auto}.phone-notice{margin-top:12px}.social-section{margin-top:20px}.divider{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:11px}.divider:before,.divider:after{content:'';height:1px;background:var(--line);flex:1}.social-buttons{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}.social-button{height:44px;border:1px solid var(--line);border-radius:4px;background:#fff;display:flex;align-items:center;justify-content:center;gap:9px;font-weight:600;font-size:12px}.social-button:hover{border-color:#aab6a7;background:#fbfcfa}.google-mark,.facebook-mark{font-family:Arial,sans-serif;font-weight:700;font-size:17px}.google-mark{color:#4285f4}.facebook-mark{color:#1877f2;font-size:21px}.popup-note{text-align:center;color:var(--muted);font-size:10px;margin:9px 0 0}@media(max-width:480px){.auth-card{padding:25px}.phone-row{grid-template-columns:1fr 1fr}}
  `] })
export class LoginComponent implements OnInit, OnDestroy {
  email = ''; password = ''; phone = ''; code = ''; countryCode = 'BD'; error = ''; notice = ''; loading = false; verifyEmailRequired = false;
  methods = { emailPassword: true, phoneLogin: false, google: false, facebook: false };
  loginMode: 'email' | 'phone' = 'email'; forgotMode = false; codeStep = false; twoStepCode = ''; phoneCodeSent = false;
  returnUrl = '/';
  countries = COUNTRY_CALLING_CODES;
  private popup: Window | null = null;
  private popupTimeout?: number;
  private readonly apiOrigin = new URL(environment.apiUrl, window.location.origin).origin;
  constructor(private auth: AuthService, private router: Router, private route: ActivatedRoute) { const target=this.route.snapshot.queryParamMap.get('returnUrl'); this.returnUrl=target?.startsWith('/')&&!target.startsWith('//')?target:'/'; }
  ngOnInit() {
    this.auth.methods().subscribe({ next: methods => this.methods = methods, error: () => undefined });
    window.addEventListener('message', this.handleExternalMessage);
  }
  ngOnDestroy() { this.cleanupPopup(); window.removeEventListener('message', this.handleExternalMessage); }
  submit() {
    if (this.loading || !this.email.trim() || !this.password) { this.error = 'Enter your email and password to continue.'; return; }
    this.loading = true; this.error = ''; this.notice = ''; this.verifyEmailRequired = false;
    this.auth.login({ email: this.email, password: this.password, ...(this.codeStep ? { code: this.twoStepCode.trim() } : {}) }).subscribe({ next: r => { if (r.twoFactorRequired) { this.codeStep = true; this.loading = false; setTimeout(() => document.getElementById('login-code')?.focus()); } else this.finishLogin(); }, error: e => { this.error = e?.error?.message || 'We couldn’t sign you in. Check your details and try again.'; this.verifyEmailRequired = this.error.toLowerCase().includes('verify your email'); this.loading = false; } });
  }
  requestReset() {
    if (!this.email.trim()) { this.error = 'Enter your email address and we’ll send a reset link if there is an account.'; return; }
    this.loading = true; this.error = ''; this.notice = '';
    this.auth.forgotPassword(this.email.trim()).subscribe({ next: r => { this.notice = r.message; this.loading = false; }, error: () => { this.error = 'We couldn’t send reset instructions right now. Please try again.'; this.loading = false; } });
  }
  requestPhoneCode() {
    const phoneNumber = this.e164Phone();
    if (!phoneNumber) { this.error = 'Enter a valid phone number.'; return; }
    this.loading = true; this.error = ''; this.notice = '';
    this.auth.requestPhoneCode(phoneNumber).subscribe({ next: r => { this.phoneCodeSent = true; this.notice = r.message; this.loading = false; }, error: () => { this.error = 'We couldn’t send a code right now. Please try again shortly.'; this.loading = false; } });
  }
  submitPhoneLogin() {
    const phoneNumber = this.e164Phone();
    if (!phoneNumber || !/^\d{4,10}$/.test(this.code)) { this.error = 'Enter your phone number and the code we sent.'; return; }
    this.loading = true; this.error = '';
    this.auth.loginWithPhone(phoneNumber, this.code).subscribe({ next: () => this.finishLogin(), error: e => { this.error = e?.error?.message || 'That code is invalid or expired.'; this.loading = false; } });
  }
  startExternal(provider: 'google' | 'facebook') {
    this.error = '';
    this.popup = window.open(this.auth.externalLoginUrl(provider, this.returnUrl), `everyday-${provider}-sign-in`, 'popup,width=520,height=680');
    if (!this.popup) { this.error = 'Allow pop-ups for this site to continue with social sign-in.'; return; }
    this.popup.focus();
    this.popupTimeout = window.setTimeout(() => { this.cleanupPopup(); this.error = 'Social sign-in timed out. Please try again.'; }, 120_000);
  }
  private readonly handleExternalMessage = (event: MessageEvent) => {
    if (event.origin !== this.apiOrigin || event.source !== this.popup || !event.data || event.data.type !== 'ecommerce:sso') return;
    this.cleanupPopup();
    if (!event.data.success || !event.data.auth) { this.error = event.data.error || 'Social sign-in could not be completed.'; return; }
    this.auth.storeExternal(event.data.auth as AuthResponse);
    const returnUrl = typeof event.data.returnUrl === 'string' && event.data.returnUrl.startsWith('/') && !event.data.returnUrl.startsWith('//') ? event.data.returnUrl : '/';
    this.router.navigateByUrl(returnUrl);
  };
  private e164Phone() { return toE164Phone(this.phone, this.countryCode); }
  private finishLogin() { this.router.navigateByUrl(this.returnUrl); }
  private cleanupPopup() { if (this.popupTimeout) window.clearTimeout(this.popupTimeout); this.popupTimeout = undefined; this.popup = null; }
}
