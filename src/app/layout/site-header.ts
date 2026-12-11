import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <header class="site-header">
      <a routerLink="/" class="brand">Microblog</a>
      <nav aria-label="Principal">
        <a routerLink="/feed" routerLinkActive="active">Feed</a>
        <a routerLink="/sobre" routerLinkActive="active">Sobre</a>
        @if (session.user(); as user) {
          <a class="me" [routerLink]="['/u', user.handle]">&#64;{{ user.handle }}</a>
          <a routerLink="/configuracoes" routerLinkActive="active">Configurações</a>
          <button type="button" class="link-button logout" (click)="logout()">Sair</button>
        } @else {
          <a routerLink="/entrar" routerLinkActive="active">Entrar</a>
          <a routerLink="/cadastro" routerLinkActive="active">Criar conta</a>
        }
      </nav>
    </header>
  `,
})
export class SiteHeader {
  protected readonly session = inject(SessionStore);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  protected logout(): void {
    this.api.logout().subscribe(() => {
      this.session.set(null);
      void this.router.navigateByUrl('/feed', { onSameUrlNavigation: 'reload' });
    });
  }
}
