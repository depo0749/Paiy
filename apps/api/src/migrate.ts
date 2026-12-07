import { readFile } from 'node:fs/promises';
import pg from 'pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required for schema migration');

const client = new pg.Client({ connectionString });
try {
  await client.connect();
  const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  await client.query(schema);
  console.log('Paiy PostgreSQL schema migration completed.');
} finally {
  await client.end().catch(() => undefined);
}
