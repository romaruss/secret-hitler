import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { closeDatabase, databaseDriver, execScript } from './index.js';
import { logger } from '../logger.js';

const schemaFile = databaseDriver === 'sqlite' ? 'schema.sqlite.sql' : 'schema.postgres.sql';
const schemaPath = fileURLToPath(new URL(`./${schemaFile}`, import.meta.url));

export const migrate = async (): Promise<void> => {
  const sql = await readFile(schemaPath, 'utf8');
  await execScript(sql);
  logger.info(`Database schema is up to date (${databaseDriver})`);
};

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  migrate()
    .then(() => closeDatabase())
    .then(() => process.exit(0))
    .catch(async (error) => {
      logger.error('Migration failed', error);
      await closeDatabase().catch(() => undefined);
      process.exit(1);
    });
}
