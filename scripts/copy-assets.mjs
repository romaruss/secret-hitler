import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const assets = [
  ['server/src/db/schema.postgres.sql', 'dist/server/src/db/schema.postgres.sql'],
  ['server/src/db/schema.sqlite.sql', 'dist/server/src/db/schema.sqlite.sql'],
];

for (const [from, to] of assets) {
  const source = resolve(root, from);
  const destination = resolve(root, to);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
  console.log(`copied ${from} -> ${to}`);
}
