import type { UserRole } from '@app/contracts';
import type { Principal } from '../../../core/auth/principal.js';
import { isUniqueViolation, type Database } from '../../../core/db/database.js';
import type { SessionRepository, UserRepository } from '../application/ports.js';
import { EmailTakenError, type User } from '../domain/User.js';

interface UserRow {
  id: string;
  email: string;
  role: UserRole;
  password_hash: string;
  created_at: Date;
}

export class SqlUserRepository implements UserRepository {
  constructor(private readonly db: Database) {}

  async create(user: User): Promise<void> {
    try {
      await this.db.query(
        'INSERT INTO users (id, email, role, password_hash, created_at) VALUES ($1, $2, $3, $4, $5)',
        [user.id, user.email, user.role, user.passwordHash, user.createdAt],
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new EmailTakenError();
      throw err;
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    const { rows } = await this.db.query<UserRow>('SELECT * FROM users WHERE email = $1', [email]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async findById(id: string): Promise<User | null> {
    const { rows } = await this.db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
    return rows[0] ? toUser(rows[0]) : null;
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    passwordHash: row.password_hash,
    createdAt: new Date(row.created_at),
  };
}

export class SqlSessionRepository implements SessionRepository {
  constructor(private readonly db: Database) {}

  async create(session: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void> {
    await this.db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
      session.tokenHash,
      session.userId,
      session.expiresAt,
    ]);
  }

  async findPrincipal(tokenHash: string, now: Date): Promise<Principal | null> {
    const { rows } = await this.db.query<{ id: string; role: UserRole }>(
      `SELECT u.id, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [tokenHash, now],
    );
    const row = rows[0];
    return row ? { userId: row.id, role: row.role } : null;
  }

  async delete(tokenHash: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  async deleteExpired(now: Date): Promise<number> {
    const { rowCount } = await this.db.query('DELETE FROM sessions WHERE expires_at <= $1', [now]);
    return rowCount;
  }
}
