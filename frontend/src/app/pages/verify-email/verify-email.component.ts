import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/services/auth.service';

@Component({ selector: 'app-verify-email', standalone: true, imports: [NgIf, FormsModule, RouterLink], template: `
  <div class="auth-wrap"><section class="auth-card surface"><span class="eyebrow">One last step</span><h1>Check your inbox.</h1><p class="auth-intro">Open the secure link we email to <strong>{{email || 'your email address'}}</strong> to activate your account.</p>
    <p *ngIf="loading" class="status-message">Verifying your email address…</p><p *ngIf="success" class="status-message" role="status">Your email is verified. Your account is ready.</p><p *ngIf="error" class="error-message" role="alert">{{error}}</p>
    <button *ngIf="success" (click)="continue()" class="button-primary full-button">{{phonePending ? 'Verify my phone' : 'Continue to the shop'}} →</button>
    <label class="field-label" for="verify-email-address">Email address</label><input id="verify-email-address" [(ngModel)]="email" type="email" autocomplete="email" class="field" placeholder="you@example.com" />
    <button (click)="resend()" [disabled]="sending" class="button-secondary full-button">{{sending ? 'Sending…' : 'Send a new verification link'}}</button><p *ngIf="notice" class="status-message" role="status">{{notice}}</p><a routerLink="/login" [queryParams]="{returnUrl: returnUrl}" class="signin-link">Back to sign in</a>
  </section></div>
  `, styles:[`.auth-wrap{min-height:58vh;display:grid;place-items:center;padding:30px 0}.auth-card{width:min(100%,460px);padding:36px}.auth-card h1{font-size:32px;margin:8px 0}.auth-intro{color:var(--muted);font-size:13px;line-height:1.7}.auth-intro strong{color:var(--ink)}.full-button{width:100%;margin-top:14px}.signin-link{display:block;text-align:center;color:var(--brand);font-size:12px;margin-top:17px}@media(max-width:480px){.auth-card{padding:24px}}`]
})
export class VerifyEmailComponent implements OnInit {
  email=''; token=''; returnUrl='/'; loading=false; sending=false; success=false; error=''; notice='';
  constructor(private route:ActivatedRoute, private auth:AuthService, private router:Router){}
  get phonePending(){const user=this.auth.user();return !!user?.phone&&!user.phoneNumberConfirmed;}
  ngOnInit(){
    this.email=this.route.snapshot.queryParamMap.get('email')??'';
    // The registration page passes on what the store answered, for example that the email could not be sent.
    this.notice=(typeof history==='undefined'?undefined:history.state?.notice)??'';
    this.token=this.route.snapshot.queryParamMap.get('token')??'';
    const destination=this.route.snapshot.queryParamMap.get('returnUrl');
    this.returnUrl=destination?.startsWith('/')&&!destination.startsWith('//')?destination:'/';
    if(!this.email||!this.token)return;
    this.loading=true;
    this.auth.confirmEmail(this.email,this.token).subscribe({next:()=>{this.success=true;this.loading=false;},error:()=>{this.error='This verification link is invalid or expired. You can request a fresh one below.';this.loading=false;}});
  }
  resend(){if(!this.email.trim()){this.error='Enter the email address you used to create your account.';return;}this.sending=true;this.error='';this.notice='';this.auth.resendConfirmation(this.email.trim(),this.returnUrl).subscribe({next:r=>{this.notice=r.message;this.sending=false;},error:()=>{this.error='We couldn’t send a new link right now. Please try again.';this.sending=false;}});}
  continue(){this.router.navigateByUrl(this.phonePending?`/verify-phone?returnUrl=${encodeURIComponent(this.returnUrl)}`:this.returnUrl);}
}
