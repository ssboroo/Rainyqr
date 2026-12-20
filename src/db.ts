import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import pg from 'pg';

export async function openDatabase() {
  const schema = readFileSync(new URL('../migrations/001.sql', import.meta.url), 'utf8');
  const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL }) : null;
  const path = process.env.SQLITE_PATH || './data/rainy.sqlite';
  if (!pool && path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const sqlite = pool ? null : new DatabaseSync(path);
  sqlite?.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000');
  if (pool) await pool.query(schema);
  else sqlite!.exec(schema);

  let pending = Promise.resolve();
  function transaction<T>(operation: (query: (sql: string, ...args: any[]) => Promise<any[]>) => Promise<T>): Promise<T> {
    async function run() {
      const client = await pool?.connect();
      const query = async (sql: string, ...args: any[]) => {
        if (client) {
          let index = 0;
          return (await client.query(sql.replace(/\?/g, () => '$' + ++index), args)).rows;
        }
        const statement = sqlite!.prepare(sql);
        if (/^(SELECT|WITH)\b/i.test(sql)) return statement.all(...args);
        statement.run(...args);
        return [];
      };
      try {
        if (client) await client.query('BEGIN');
        else sqlite!.exec('BEGIN IMMEDIATE');
        await query('INSERT INTO demo (id, started) VALUES (1, ?) ON CONFLICT (id) DO NOTHING', Date.now());
        if (client) await query('SELECT id FROM demo WHERE id = 1 FOR UPDATE');
        const result = await operation(query);
        if (client) await client.query('COMMIT');
        else sqlite!.exec('COMMIT');
        return result;
      } catch (error) {
        if (client) await client.query('ROLLBACK');
        else if (sqlite!.isTransaction) sqlite!.exec('ROLLBACK');
        throw error;
      } finally {
        client?.release();
      }
    }
    if (pool) return run();
    const result = pending.then(run);
    pending = result.then(() => {}, () => {});
    return result;
  }
  // Existing shared records stay separate from all Microsoft accounts.
  await transaction(async query => {
    for (const table of ['documents', 'events']) {
      if (pool || !sqlite!.prepare('PRAGMA table_info(' + table + ')').all().some(col => col.name === 'owner_id')) {
        await query("ALTER TABLE " + table + " ADD COLUMN " + (pool ? "IF NOT EXISTS " : "") + "owner_id TEXT NOT NULL DEFAULT 'legacy'");
      }
      await query('CREATE INDEX IF NOT EXISTS ' + table + '_owner ON ' + table + '(owner_id)');
    }
  });
  return transaction;
}
