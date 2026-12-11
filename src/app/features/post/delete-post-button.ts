import { Component, inject, input, output, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';

@Component({
  selector: 'app-delete-post-button',
  template: `
    @if (confirming()) {
      <span>Excluir este post?</span>
      <button type="button" class="link-button danger" [disabled]="pending()" (click)="confirm()">
        Confirmar
      </button>
      <button
        type="button"
        class="link-button"
        [disabled]="pending()"
        (click)="confirming.set(false)"
      >
        Cancelar
      </button>
    } @else {
      <button type="button" class="link-button" (click)="confirming.set(true)">Excluir</button>
    }
    @if (error()) {
      <p role="alert" class="form-error">{{ error() }}</p>
    }
  `,
})
export class DeletePostButton {
  readonly postId = input.required<number>();
  readonly deleted = output<void>();

  private readonly api = inject(ApiService);
  protected readonly confirming = signal(false);
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected confirm(): void {
    this.pending.set(true);
    this.error.set(null);
    this.api.deletePost(this.postId()).subscribe({
      next: () => this.deleted.emit(),
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
