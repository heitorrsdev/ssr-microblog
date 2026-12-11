import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';
import { safeNext } from '../../core/safe-next';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <h1>Entrar</h1>
    <form class="stacked-form" [formGroup]="form" (ngSubmit)="submit()">
      <label for="handle">Nome de usuário</label>
      <input
        id="handle"
        formControlName="handle"
        autocomplete="username"
        autocapitalize="none"
        autocorrect="off"
        spellcheck="false"
      />
      <label for="password">Senha</label>
      <input
        id="password"
        type="password"
        formControlName="password"
        autocomplete="current-password"
      />
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
      <button type="submit" class="button" [disabled]="form.invalid || pending()">Entrar</button>
    </form>
    <p>
      Ainda não tem conta?
      <a routerLink="/cadastro" [queryParams]="{ next: next() }">Criar conta</a>
    </p>
  `,
})
export class LoginPage {
  readonly next = input<string>();

  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly form = inject(NonNullableFormBuilder).group({
    handle: ['', [Validators.required, Validators.maxLength(20)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    inject(SeoService).set({
      title: 'Entrar',
      description: 'Entre na sua conta do microblog.',
      path: '/entrar',
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.api.login(this.form.getRawValue()).subscribe({
      next: (user) => {
        this.session.set(user);
        void this.router.navigateByUrl(safeNext(this.next()));
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
