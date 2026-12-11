import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { DeletePostButton } from './delete-post-button';

async function render(deletePost = vi.fn(() => of(undefined))) {
  TestBed.configureTestingModule({
    providers: [{ provide: ApiService, useValue: { deletePost } }],
  });
  const fixture = TestBed.createComponent(DeletePostButton);
  fixture.componentRef.setInput('postId', 7);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const click = async (name: string) => {
    const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    if (!button) throw new Error(`missing ${name}`);
    button.click();
    await fixture.whenStable();
  };
  return { fixture, el, click, deletePost };
}

describe('DeletePostButton', () => {
  it('asks for confirmation before deleting', async () => {
    const { el, click, deletePost } = await render();

    await click('Excluir');

    expect(el.textContent).toContain('Excluir este post?');
    expect(deletePost).not.toHaveBeenCalled();
  });

  it('can be cancelled', async () => {
    const { el, click } = await render();

    await click('Excluir');
    await click('Cancelar');

    expect(el.textContent).not.toContain('Excluir este post?');
  });

  it('deletes after confirming and emits deleted', async () => {
    const { fixture, click, deletePost } = await render();
    const deleted = vi.fn();
    fixture.componentInstance.deleted.subscribe(deleted);

    await click('Excluir');
    await click('Confirmar');

    expect(deletePost).toHaveBeenCalledWith(7);
    expect(deleted).toHaveBeenCalled();
  });

  it('disables cancelling while the deletion is pending', async () => {
    const { el, click } = await render(vi.fn(() => new Subject<undefined>()));

    await click('Excluir');
    await click('Confirmar');

    const cancel = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Cancelar',
    );
    expect(cancel?.disabled).toBe(true);
  });
});
