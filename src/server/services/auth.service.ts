import type { LoginInput, MeDto, SignupInput } from '../../shared/dto';
import type { UserRow, UsersRepository } from '../db/users.repository';
import { ConflictError, UnauthorizedError } from '../errors';
import { hashPassword, verifyPassword } from '../password';
import { toMeDto } from './mappers';
import type { NewSession, SessionsService } from './sessions.service';

export interface AuthResult {
  user: MeDto;
  session: NewSession;
}

export function createAuthService(deps: { users: UsersRepository; sessions: SessionsService }) {
  // Unknown handles still pay for one scrypt run, so response time does not reveal which handles exist.
  const decoyHash = hashPassword('decoy-password');

  function start(user: UserRow): AuthResult {
    return { user: toMeDto(user), session: deps.sessions.create(user.id) };
  }

  return {
    async signup(input: SignupInput): Promise<AuthResult> {
      // Hashing first keeps the check and the insert in one synchronous turn, so no other request takes the handle in between.
      const passwordHash = await hashPassword(input.password);
      if (deps.users.findByHandle(input.handle)) {
        throw new ConflictError('handle_taken', 'Handle already taken');
      }
      return start(
        deps.users.insert({ handle: input.handle, displayName: input.displayName, passwordHash }),
      );
    },

    async login(input: LoginInput): Promise<AuthResult> {
      const user = deps.users.findByHandle(input.handle);
      const valid = await verifyPassword(input.password, user?.passwordHash ?? (await decoyHash));
      if (!user?.passwordHash || !valid) {
        throw new UnauthorizedError('invalid_credentials', 'Invalid handle or password');
      }
      return start(user);
    },

    logout(token: string): void {
      deps.sessions.delete(token);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
