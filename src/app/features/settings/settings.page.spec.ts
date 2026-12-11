import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { MeDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { SessionStore } from '../../core/session.store';
import { SettingsPage } from './settings.page';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: 'Oi' };

async function render(updateProfile: ApiService['updateProfile']) {
  const session = { user: signal<MeDto | null>(maria), set: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: ApiService, useValue: { updateProfile } },
      { provide: SessionStore, useValue: session },
    ],
  });
  const fixture = TestBed.createComponent(SettingsPage);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const field = (selector: string) => {
    const input = el.querySelector<HTMLInputElement>(selector);
    if (!input) throw new Error(`missing ${selector}`);
    return input;
  };
  const type = (selector: string, value: string) => {
    const input = field(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  return { fixture, el, session, field, type };
}

describe('SettingsPage', () => {
  it('prefills the form from the session', async () => {
    const { field } = await render(vi.fn());

    expect(field('#displayName').value).toBe('Maria');
    expect(field('#bio').value).toBe('Oi');
  });

  it('saves, stores the user, shows the status and resets to the server values', async () => {
    const saved: MeDto = { handle: 'maria', displayName: 'Maria Silva', bio: 'Nova bio' };
    const updateProfile = vi.fn(() => of(saved));
    const { fixture, el, session, field, type } = await render(updateProfile);

    type('#displayName', '  Maria Silva  ');
    type('#bio', ' Nova bio ');
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(updateProfile).toHaveBeenCalledWith({
      displayName: '  Maria Silva  ',
      bio: ' Nova bio ',
    });
    expect(session.set).toHaveBeenCalledWith(saved);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Perfil atualizado.');
    expect(field('#displayName').value).toBe('Maria Silva');
    expect(field('#bio').value).toBe('Nova bio');
  });

  it('clears the saved status when the user edits again', async () => {
    const { fixture, el, type } = await render(vi.fn(() => of(maria)));

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    type('#bio', 'Outra');
    await fixture.whenStable();

    expect(el.querySelector('[role="status"]')).toBeNull();
  });

  it('keeps the form invalid for a whitespace-only display name', async () => {
    const { fixture, el, type } = await render(vi.fn());

    type('#displayName', '   ');
    await fixture.whenStable();

    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  });
});
