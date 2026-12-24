import { Component } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgFor, NgIf } from '@angular/common';
import { AuthService } from '../../core/services/auth.service';
import { COUNTRY_CALLING_CODES, toE164Phone } from '../../core/country-calling-codes';

@Component({ selector: 'app-register', standalone: true, imports: [FormsModule, RouterLink, NgIf, NgFor], template: `
  <div class="auth-wrap"><div class="auth-card surface register-card"><span class="eyebrow">Start with the good stuff</span><h1>Create your account.</h1><p class="auth-intro">A few details and you’re on your way.</p>
    <div class="name-pair"><div><label class="field-label" for="first-name">First name</label><input id="first-name" [(ngModel)]="firstName" autocomplete="given-name" class="field" /></div><div><label class="field-label" for="last-name">Last name</label><input id="last-name" [(ngModel)]="lastName" autocomplete="family-name" class="field" /></div></div>
    <label class="field-label" for="register-email">Email address</label><input id="register-email" [(ngModel)]="email" type="email" autocomplete="email" class="field register-field" placeholder="you@example.com" />
    <label class="field-label" for="register-phone">Phone number <span class="optional">Optional</span></label><div class="phone-row"><select class="field country-select" [(ngModel)]="countryCode" aria-label="Country calling code"><option *ngFor="let country of countries" [value]="country.countryCode">{{country.name}} ({{country.dialCode}})</option></select><input id="register-phone" [(ngModel)]="phone" type="tel" autocomplete="tel-national" inputmode="tel" class="field" placeholder="Local phone number" /></div><p class="field-hint">Choose your country code. You can verify this number later to sign in by SMS.</p>
    <label class="field-label" for="register-password">Password</label><input id="register-password" [(ngModel)]="password" type="password" autocomplete="new-password" class="field" placeholder="Create a strong password" /><p class="field-hint password-hint">At least 10 characters, with uppercase, lowercase, a number, and a symbol.</p>
    <p *ngIf="error" class="error-message" role="alert">{{error}}</p><button (click)="submit()" [disabled]="submitting" class="button-primary auth-submit">{{submitting ? 'Creating your account…' : 'Create account'}} <span *ngIf="!submitting">→</span></button>
    <p class="auth-switch">Already have an account? <a routerLink="/login" [queryParams]="returnUrl ? {returnUrl: returnUrl} : null">Sign in</a></p>
  </div></div>
  `, styles: [`
    .auth-wrap{min-height:60vh;display:grid;place-items:center;padding:30px 0}.auth-card{width:min(100%,480px);padding:38px}.auth-card h1{font-size:32px;margin:8px 0}.auth-intro{color:var(--muted);font-size:13px;margin-bottom:22px}.name-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px}.name-pair .field{margin-top:5px}.register-field{margin-bottom:16px}.optional{font-weight:400;color:var(--muted);margin-left:5px}.phone-row{display:grid;grid-template-columns:minmax(145px, .9fr) 1.1fr;gap:8px}.country-select{padding-inline:9px}.field-hint{font-size:10px;color:var(--muted);margin:5px 0 15px}.password-hint{margin-bottom:0}.auth-submit{width:100%;margin-top:18px}.auth-switch{text-align:center;color:var(--muted);font-size:12px;margin:20px 0 0}.auth-switch a{color:var(--brand);font-weight:600}@media(max-width:480px){.auth-card{padding:24px}.name-pair{grid-template-columns:1fr}.phone-row{grid-template-columns:1fr 1fr}}
  `] })
export class RegisterComponent {
  firstName = ''; lastName = ''; email = ''; phone = ''; password = ''; error = ''; submitting = false;
  countryCode = 'BD'; countries = COUNTRY_CALLING_CODES;
  returnUrl = '';
  constructor(private auth: AuthService, private router: Router, private route: ActivatedRoute) { this.email = route.snapshot.queryParamMap.get('email') ?? ''; const target = route.snapshot.queryParamMap.get('returnUrl'); this.returnUrl = target?.startsWith('/') && !target.startsWith('//') ? target : ''; }
  submit() {
    if (this.submitting) return;
    if (!this.firstName.trim() || !this.lastName.trim() || !this.email.trim()) { this.error = 'Please complete your name and email address.'; return; }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{10,128}$/.test(this.password)) { this.error = 'Use a password with at least 10 characters, uppercase and lowercase letters, a number, and a symbol.'; return; }
    const phone = this.phone.trim() ? toE164Phone(this.phone, this.countryCode) : undefined;
    if (this.phone.trim() && !phone) { this.error = 'Enter a valid phone number for the selected country.'; return; }
    this.submitting = true; this.error = '';
    this.auth.register({ firstName: this.firstName.trim(), lastName: this.lastName.trim(), email: this.email.trim(), phone, password: this.password, returnUrl: this.returnUrl || '/' }).subscribe({
      next: r => this.router.navigate(['/verify-email'], { state: { notice: r.message }, queryParams: { email: this.email.trim(), returnUrl: this.returnUrl || '/' } }),
      error: e => { this.error = e?.error?.message || 'We couldn’t create your account. Please check your details and try again.'; this.submitting = false; }
    });
  }
}
