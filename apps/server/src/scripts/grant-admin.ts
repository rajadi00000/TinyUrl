// Usage: npm run admin:grant -w @app/server -- someone@example.com [--revoke]
import { loadConfig } from '../config/env.js';
import { openDatabase } from '../core/db/database.js';

try {
  process.loadEnvFile();
} catch {
  // .env is optional
}

const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error('Usage: admin:grant <email> [--revoke]');
  process.exit(2);
}
const role = flag === '--revoke' ? 'user' : 'admin';

const db = await openDatabase(loadConfig().database);
try {
  const { rowCount } = await db.query('UPDATE users SET role = $1 WHERE email = $2', [role, email.toLowerCase()]);
  if (rowCount === 0) {
    console.error(`No user with email ${email}. They need to sign up first.`);
    process.exitCode = 1;
  } else {
    console.log(`${email} is now ${role === 'admin' ? 'an admin' : 'a regular user'}.`);
  }
} finally {
  await db.close();
}
