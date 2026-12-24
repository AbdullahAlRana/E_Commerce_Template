import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgIf } from '@angular/common';
import { AuthService } from '../../core/services/auth.service';

@Component({selector:'app-verify-phone',standalone:true,imports:[RouterLink,FormsModule,NgIf],template:`
  <div class="auth-wrap"><section class="auth-card surface"><span class="eyebrow">Keep your account yours</span><h1>Verify your phone.</h1><p class="auth-intro">We’ll send a one-time code to <strong>{{phone}}</strong>. Once verified, you can use this number to sign in.</p>
    <p *ngIf="notice" class="status-message" role="status">{{notice}}</p><p *ngIf="error" class="error-message" role="alert">{{error}}</p>
    <button *ngIf="!codeSent" (click)="sendCode()" [disabled]="loading" class="button-primary full-button">{{loading?'Sending…':'Text me a code'}}</button>
    <ng-container *ngIf="codeSent"><label class="field-label" for="verify-phone-code">6-digit code</label><input id="verify-phone-code" [(ngModel)]="code" class="field" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="Enter the code from your text" (keyup.enter)="confirm()" /><button (click)="confirm()" [disabled]="loading" class="button-primary full-button">{{loading?'Verifying…':'Verify phone'}}</button><button (click)="sendCode()" [disabled]="loading" class="text-action">Send a new code</button></ng-container>
    <a [routerLink]="[]" (click)="$event.preventDefault(); router.navigateByUrl(returnUrl)" class="skip-link">I’ll do this later</a>
  </section></div>
  `,styles:[`.auth-wrap{min-height:58vh;display:grid;place-items:center;padding:30px 0}.auth-card{width:min(100%,440px);padding:36px}.auth-card h1{font-size:32px;margin:8px 0}.auth-intro{font-size:13px;color:var(--muted);line-height:1.7}.auth-intro strong{color:var(--ink)}.full-button{width:100%;margin-top:14px}.text-action{display:block;margin:8px auto;border:0;background:none;color:var(--brand);font-size:12px}.skip-link{display:block;text-align:center;color:var(--muted);font-size:11px;margin-top:18px}@media(max-width:480px){.auth-card{padding:24px}}`]
})
export class VerifyPhoneComponent implements OnInit {
  phone='';code='';codeSent=false;loading=false;error='';notice='';
  returnUrl='/';
  constructor(private auth:AuthService,readonly router:Router,private route:ActivatedRoute){}
  ngOnInit(){this.phone=this.auth.user()?.phone??'';const target=this.route.snapshot.queryParamMap.get('returnUrl');this.returnUrl=target?.startsWith('/')&&!target.startsWith('//')?target:'/';if(!this.phone)this.router.navigateByUrl(this.returnUrl);}
  sendCode(){if(!this.phone)return;this.loading=true;this.error='';this.notice='';this.auth.sendPhoneVerificationCode(this.phone).subscribe({next:r=>{this.codeSent=true;this.notice=r.message;this.loading=false;},error:e=>{this.error=e?.error?.message||'We couldn’t send a code right now.';this.loading=false;}});}
  confirm(){if(!/^\d{4,10}$/.test(this.code)){this.error='Enter the code from your text message.';return;}this.loading=true;this.error='';this.auth.confirmPhone(this.phone,this.code).subscribe({next:r=>{this.auth.markPhoneVerified();this.notice=r.message;this.loading=false;this.router.navigateByUrl(this.returnUrl);},error:e=>{this.error=e?.error?.message||'That code is invalid or expired.';this.loading=false;}});}
}
