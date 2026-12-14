import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import { logger } from '../logger.js';

const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url));

export const migrate = async (): Promise<void> => {
  const sql = await readFile(schemaPath, 'utf8');
  await pool.query(sql);
  logger.info('Database schema is up to date');
};

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  migrate()
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch((error) => {
      logger.error('Migration failed', error);
      process.exit(1);
    });
}
