import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Principal } from '../../../core/auth/principal.js';
import { InvalidCredentialsError, type User } from '../domain/User.js';
import type { PasswordHasher, SessionRepository, UserRepository } from './ports.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface IssuedSession {
  user: User;
  token: string;
  expiresAt: Date;
}

export interface AuthServiceDeps {
  users: UserRepository;
  sessions: SessionRepository;
  hasher: PasswordHasher;
  sessionTtlDays: number;
  clock?: () => Date;
}

/** Only the hash is stored, so a leaked sessions table can't be replayed. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class AuthService {
  private readonly clock: () => Date;
  // Verified against when the email is unknown, so response time doesn't reveal which emails exist.
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly deps: AuthServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  async signUp(email: string, password: string): Promise<IssuedSession> {
    const user: User = {
      id: randomUUID(),
      email,
      role: 'user',
      passwordHash: await this.deps.hasher.hash(password),
      createdAt: this.clock(),
    };
    await this.deps.users.create(user);
    return this.issueSession(user);
  }

  async signIn(email: string, password: string): Promise<IssuedSession> {
    const user = await this.deps.users.findByEmail(email);
    if (!user) {
      this.dummyHash ??= this.deps.hasher.hash(randomUUID());
      await this.deps.hasher.verify(password, await this.dummyHash);
      throw new InvalidCredentialsError();
    }
    if (!(await this.deps.hasher.verify(password, user.passwordHash))) {
      throw new InvalidCredentialsError();
    }
    return this.issueSession(user);
  }

  async signOut(token: string): Promise<void> {
    await this.deps.sessions.delete(hashSessionToken(token));
  }

  async authenticate(token: string): Promise<Principal | null> {
    return this.deps.sessions.findPrincipal(hashSessionToken(token), this.clock());
  }

  async getUser(id: string): Promise<User | null> {
    return this.deps.users.findById(id);
  }

  async cleanupExpiredSessions(): Promise<number> {
    return this.deps.sessions.deleteExpired(this.clock());
  }

  private async issueSession(user: User): Promise<IssuedSession> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(this.clock().getTime() + this.deps.sessionTtlDays * DAY_MS);
    await this.deps.sessions.create({ tokenHash: hashSessionToken(token), userId: user.id, expiresAt });
    return { user, token, expiresAt };
  }
}
