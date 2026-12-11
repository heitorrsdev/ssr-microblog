import { isPlatformServer } from '@angular/common';
import {
  ApplicationRef,
  Injectable,
  PLATFORM_ID,
  REQUEST,
  TransferState,
  inject,
  makeStateKey,
  signal,
} from '@angular/core';
import { catchError, firstValueFrom, map, of } from 'rxjs';
import type { MeDto } from '../../shared/dto';
import { ApiService } from './api.service';

const SESSION_KEY = makeStateKey<MeDto | null>('session');

@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly api = inject(ApiService);
  private readonly transferState = inject(TransferState);
  private readonly appRef = inject(ApplicationRef);
  private readonly isServer = isPlatformServer(inject(PLATFORM_ID));
  private readonly request = inject(REQUEST, { optional: true });
  private readonly current = signal<MeDto | null>(null);

  readonly user = this.current.asReadonly();

  init(): Promise<void> {
    if (this.isServer) {
      return this.request ? this.loadForServerRender() : Promise.resolve();
    }
    if (this.transferState.hasKey(SESSION_KEY)) {
      this.current.set(this.transferState.get(SESSION_KEY, null));
      return Promise.resolve();
    }
    // Prerendered HTML is anonymous; loading after hydration keeps the DOM matching it (ADR 0008).
    void this.appRef.whenStable().then(() => this.refresh());
    return Promise.resolve();
  }

  set(user: MeDto | null): void {
    this.current.set(user);
  }

  private async loadForServerRender(): Promise<void> {
    await this.refresh();
    this.transferState.set(SESSION_KEY, this.current());
  }

  private async refresh(): Promise<void> {
    const user = await firstValueFrom(
      this.api.me().pipe(
        map(({ user }) => user),
        catchError(() => of(null)),
      ),
    );
    this.current.set(user);
  }
}
