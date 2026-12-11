import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';
import { safeNext } from '../../core/safe-next';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-signup-page',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <h1>Criar conta</h1>
    <form class="stacked-form" [formGroup]="form" (ngSubmit)="submit()">
      <label for="handle">Nome de usuário</label>
      <input
        id="handle"
        formControlName="handle"
        autocomplete="username"
        aria-describedby="handle-hint"
      />
      <small id="handle-hint">De 3 a 20 caracteres: letras minúsculas, números e _.</small>
      <label for="displayName">Nome de exibição</label>
      <input id="displayName" formControlName="displayName" autocomplete="name" />
      <label for="password">Senha</label>
      <input
        id="password"
        type="password"
        formControlName="password"
        autocomplete="new-password"
        aria-describedby="password-hint"
      />
      <small id="password-hint">De 8 a 128 caracteres.</small>
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
      <button type="submit" class="button" [disabled]="form.invalid || pending()">
        Criar conta
      </button>
    </form>
    <p>Já tem conta? <a routerLink="/entrar" [queryParams]="{ next: next() }">Entrar</a></p>
  `,
})
export class SignupPage {
  readonly next = input<string>();

  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly form = inject(NonNullableFormBuilder).group({
    handle: ['', [Validators.required, Validators.pattern(/^[a-z0-9_]{3,20}$/)]],
    displayName: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(50)]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
  });
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    inject(SeoService).set({
      title: 'Criar conta',
      description: 'Crie sua conta no microblog.',
      path: '/cadastro',
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.api.signup(this.form.getRawValue()).subscribe({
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
