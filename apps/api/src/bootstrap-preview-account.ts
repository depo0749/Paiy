import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { pool } from './db.js';

async function bootstrapPreviewAccount(): Promise<void> {
  const email = (process.env.PAIY_BOOTSTRAP_EMAIL ?? '').trim().toLowerCase();
  const displayName = (process.env.PAIY_BOOTSTRAP_DISPLAY_NAME ?? '').trim();
  const password = process.env.PAIY_BOOTSTRAP_PASSWORD ?? '';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    throw new Error('PAIY_BOOTSTRAP_EMAIL_INVALID');
  }
  if (displayName.length < 2 || displayName.length > 120 || password.length < 10 || password.length > 128) {
    throw new Error('PAIY_BOOTSTRAP_INPUT_INVALID');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const result = await pool.query(
    'INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING RETURNING id',
    [randomUUID(), email, displayName, passwordHash],
  );
  console.log(result.rowCount ? 'PAIY_BOOTSTRAP_RESULT=CREATED' : 'PAIY_BOOTSTRAP_RESULT=ALREADY_EXISTS');
}

try {
  await bootstrapPreviewAccount();
} finally {
  await pool.end();
}
