import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-settings-page',
  imports: [ReactiveFormsModule],
  template: `
    <h1>Configurações</h1>
    <form class="stacked-form" [formGroup]="form" (ngSubmit)="submit()">
      <label for="displayName">Nome de exibição</label>
      <input id="displayName" formControlName="displayName" autocomplete="name" />
      <label for="bio">Bio</label>
      <textarea id="bio" formControlName="bio" rows="3" maxlength="160"></textarea>
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
      @if (saved()) {
        <p role="status">Perfil atualizado.</p>
      }
      <button type="submit" class="button" [disabled]="form.invalid || pending()">Salvar</button>
    </form>
  `,
})
export class SettingsPage {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  protected readonly form = inject(NonNullableFormBuilder).group({
    displayName: [
      this.session.user()?.displayName ?? '',
      [Validators.required, Validators.pattern(/\S/), Validators.maxLength(50)],
    ],
    bio: [this.session.user()?.bio ?? '', [Validators.maxLength(160)]],
  });
  protected readonly pending = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.saved.set(false));
    inject(SeoService).set({
      title: 'Configurações',
      description: 'Edite seu perfil.',
      noindex: true,
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      return;
    }
    this.pending.set(true);
    this.saved.set(false);
    this.error.set(null);
    this.api.updateProfile(this.form.getRawValue()).subscribe({
      next: (user) => {
        this.session.set(user);
        this.form.reset({ displayName: user.displayName, bio: user.bio });
        this.saved.set(true);
        this.pending.set(false);
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
