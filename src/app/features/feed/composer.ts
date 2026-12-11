import { Component, computed, inject, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import type { PostDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';

const MAX_LENGTH = 280;

@Component({
  selector: 'app-composer',
  imports: [ReactiveFormsModule],
  template: `
    <form class="composer" [formGroup]="form" (ngSubmit)="submit()">
      <label for="composer-body">Novo post</label>
      <textarea
        id="composer-body"
        formControlName="body"
        rows="3"
        [maxLength]="maxLength"
        [readOnly]="pending()"
      ></textarea>
      <div class="composer-footer">
        <span class="counter" aria-live="polite">{{ remaining() }}</span>
        <button type="submit" class="button" [disabled]="!canSubmit()">Publicar</button>
      </div>
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
    </form>
  `,
})
export class Composer {
  readonly posted = output<PostDto>();

  private readonly api = inject(ApiService);
  protected readonly maxLength = MAX_LENGTH;
  protected readonly form = inject(NonNullableFormBuilder).group({ body: [''] });
  private readonly body = toSignal(this.form.controls.body.valueChanges, { initialValue: '' });
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly remaining = computed(() => MAX_LENGTH - this.body().length);
  protected readonly canSubmit = computed(
    () => this.body().trim().length > 0 && this.remaining() >= 0 && !this.pending(),
  );

  protected submit(): void {
    if (!this.canSubmit()) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.api.createPost(this.body()).subscribe({
      next: (post) => {
        this.form.reset();
        this.pending.set(false);
        this.posted.emit(post);
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
