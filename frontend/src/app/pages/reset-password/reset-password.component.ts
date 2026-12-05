import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgIf } from '@angular/common';
import { AuthService } from '../../core/services/auth.service';

@Component({selector:'app-reset-password',standalone:true,imports:[FormsModule,NgIf,RouterLink],template:`
  <div class="auth-wrap"><section class="auth-card surface"><span class="eyebrow">A fresh start</span><h1>Choose a new password.</h1><p class="auth-intro">Use a strong password you haven’t used here before.</p>
    <ng-container *ngIf="!success"><label class="field-label" for="new-password">New password</label><input id="new-password" [(ngModel)]="password" type="password" autocomplete="new-password" class="field form-field" /><label class="field-label" for="confirm-password">Confirm password</label><input id="confirm-password" [(ngModel)]="confirmPassword" type="password" autocomplete="new-password" class="field form-field" /><p class="field-hint">At least 10 characters, with uppercase, lowercase, a number, and a symbol.</p><p *ngIf="error" class="error-message" role="alert">{{error}}</p><button (click)="submit()" [disabled]="loading" class="button-primary full-button">{{loading?'Updating…':'Update password'}}</button></ng-container>
    <p *ngIf="success" class="status-message">Your password has been updated. You can sign in with it now.</p><a *ngIf="success" routerLink="/login" class="button-primary full-button">Go to sign in →</a>
  </section></div>
  `,styles:[`.auth-wrap{min-height:58vh;display:grid;place-items:center;padding:30px 0}.auth-card{width:min(100%,440px);padding:36px}.auth-card h1{font-size:31px;margin:8px 0}.auth-intro,.field-hint{font-size:12px;color:var(--muted)}.form-field{margin-bottom:15px}.field-hint{font-size:10px}.full-button{width:100%;margin-top:14px;box-sizing:border-box}@media(max-width:480px){.auth-card{padding:24px}}`]
})
export class ResetPasswordComponent implements OnInit {
  email='';token='';password='';confirmPassword='';loading=false;success=false;error='';
  constructor(private route:ActivatedRoute,private auth:AuthService){}
  ngOnInit(){this.email=this.route.snapshot.queryParamMap.get('email')??'';this.token=this.route.snapshot.queryParamMap.get('token')??'';if(!this.email||!this.token)this.error='This reset link is incomplete. Request a new one from the sign-in page.';}
  submit(){
    if(!this.email||!this.token){this.error='This reset link is incomplete.';return;}
    if(!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{10,128}$/.test(this.password)){this.error='Use at least 10 characters, with uppercase and lowercase letters, a number, and a symbol.';return;}
    if(this.password!==this.confirmPassword){this.error='The passwords do not match.';return;}
    this.loading=true;this.error='';this.auth.resetPassword(this.email,this.token,this.password).subscribe({next:()=>{this.success=true;this.loading=false;},error:e=>{this.error=e?.error?.message||'This reset link may have expired. Request a new one and try again.';this.loading=false;}});
  }
}
