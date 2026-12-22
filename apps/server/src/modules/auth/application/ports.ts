import type { Principal } from '../../../core/auth/principal.js';
import type { User } from '../domain/User.js';

export interface UserRepository {
  /** @throws EmailTakenError */
  create(user: User): Promise<void>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
}

export interface SessionRepository {
  create(session: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void>;
  /** The session's user if the session exists and hasn't expired. */
  findPrincipal(tokenHash: string, now: Date): Promise<Principal | null>;
  delete(tokenHash: string): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}
