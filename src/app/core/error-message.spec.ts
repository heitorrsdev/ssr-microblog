import { HttpErrorResponse } from '@angular/common/http';
import { errorMessage } from './error-message';

const apiError = (status: number, code: string) =>
  new HttpErrorResponse({ status, error: { error: { code, message: 'x' } } });

describe('errorMessage', () => {
  it.each([
    ['invalid_credentials', 'Usuário ou senha inválidos.'],
    ['too_many_attempts', 'Muitas tentativas. Tente novamente em alguns minutos.'],
    ['handle_taken', 'Esse nome de usuário já está em uso.'],
    ['invalid_request', 'Confira os campos e tente novamente.'],
  ])('translates %s', (code, message) => {
    expect(errorMessage(apiError(400, code))).toBe(message);
  });

  it('falls back to a generic message', () => {
    expect(errorMessage(apiError(500, 'internal_error'))).toBe(
      'Não foi possível concluir. Tente novamente.',
    );
    expect(errorMessage(apiError(400, 'constructor'))).toBe(
      'Não foi possível concluir. Tente novamente.',
    );
    expect(errorMessage(new Error('offline'))).toBe('Não foi possível concluir. Tente novamente.');
  });
});
