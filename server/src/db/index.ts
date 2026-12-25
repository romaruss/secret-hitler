import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { env } from '../env.js';
import { logger } from '../logger.js';

export type DatabaseDriver = 'postgres' | 'sqlite';
export type DbRow = Record<string, unknown>;

const { Pool } = pg;

const databaseUrl = env.DATABASE_URL;
const isPostgres = /^postgres(ql)?:\/\//.test(databaseUrl);
const isSqlite = databaseUrl.startsWith('sqlite:');

if (!isPostgres && !isSqlite) {
  throw new Error(
    'DATABASE_URL must start with postgres://, postgresql:// or sqlite: (e.g. sqlite:./data/secret-hitler.db)',
  );
}

export const databaseDriver: DatabaseDriver = isSqlite ? 'sqlite' : 'postgres';

pg.types.setTypeParser(20, (value: string) => Number.parseInt(value, 10));

let pool: pg.Pool | null = null;
let sqlite: DatabaseSync | null = null;

const toPostgresPlaceholders = (text: string): string => {
  let index = 0;
  let inString = false;
  let result = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === "'") {
      if (inString && text[i + 1] === "'") {
        result += "''";
        i += 1;
        continue;
      }
      inString = !inString;
      result += char;
      continue;
    }
    if (!inString && char === '?') {
      index += 1;
      result += `$${index}`;
      continue;
    }
    result += char;
  }
  return result;
};

type SqliteValue = null | number | bigint | string | Uint8Array;

const toSqliteValue = (value: unknown): SqliteValue => {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
    return value;
  }
  if (value instanceof Uint8Array) {
    return value;
  }
  throw new Error(`Unsupported SQLite parameter type: ${typeof value}`);
};

const openSqlite = (url: string): DatabaseSync => {
  const spec = url.slice('sqlite:'.length);
  if (spec.length === 0) {
    throw new Error(
      'SQLite DATABASE_URL is missing a file path (e.g. sqlite:./data/secret-hitler.db)',
    );
  }
  const filename =
    spec === ':memory:' ? ':memory:' : resolve(process.cwd(), spec.replace(/^\/\//, ''));
  if (filename !== ':memory:') {
    mkdirSync(dirname(filename), { recursive: true });
  }
  const database = new DatabaseSync(filename);
  database.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  return database;
};

if (isPostgres) {
  pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  pool.on('error', (error) => {
    logger.error('Unexpected PostgreSQL pool error', error);
  });
} else {
  sqlite = openSqlite(databaseUrl);
}

export const nowIso = (): string => new Date().toISOString();

export const query = async <T = DbRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> => {
  if (pool) {
    const result = await pool.query(toPostgresPlaceholders(text), [...params]);
    return result.rows as T[];
  }
  if (sqlite) {
    const statement = sqlite.prepare(text);
    return statement.all(...params.map(toSqliteValue)) as T[];
  }
  return [];
};

export const queryOne = async <T = DbRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<T | undefined> => {
  const rows = await query<T>(text, params);
  return rows[0];
};

export const execScript = async (sql: string): Promise<void> => {
  if (pool) {
    await pool.query(sql);
    return;
  }
  sqlite?.exec(sql);
};

export const closeDatabase = async (): Promise<void> => {
  if (pool) {
    await pool.end();
  }
  sqlite?.close();
};
