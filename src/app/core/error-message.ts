import { HttpErrorResponse } from '@angular/common/http';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Usuário ou senha inválidos.',
  too_many_attempts: 'Muitas tentativas. Tente novamente em alguns minutos.',
  handle_taken: 'Esse nome de usuário já está em uso.',
  invalid_request: 'Confira os campos e tente novamente.',
};

const GENERIC = 'Não foi possível concluir. Tente novamente.';

export function errorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) {
    return GENERIC;
  }
  const code = (error.error as { error?: { code?: string } } | null)?.error?.code;
  return code && Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : GENERIC;
}
