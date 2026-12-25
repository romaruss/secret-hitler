import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

describe('sqlite database backend', () => {
  it('migrates idempotently and supports auth and stat queries', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'secret-hitler-sqlite-'));
    const previousUrl = process.env.DATABASE_URL;
    const previousEnv = process.env.NODE_ENV;
    process.env.DATABASE_URL = `sqlite:${path.join(dir, 'test.db')}`;
    process.env.NODE_ENV = 'test';
    vi.resetModules();
    try {
      const db = await import('../src/db/index.js');
      try {
        const { migrate } = await import('../src/db/migrate.js');
        await migrate();
        await migrate();

        const { authenticateToken, incrementStat, loginGuest, registerEmail, renameUser } =
          await import('../src/auth/service.js');
        const first = await loginGuest();
        const second = await loginGuest();
        expect(first.user).toMatchObject({ id: 1, name: 'guest1', guest: true });
        expect(second.user.id).toBe(2);
        expect(await authenticateToken(first.token)).toMatchObject({ id: 1, guest: true });
        expect(await authenticateToken('invalid-token')).toBeNull();

        const renamed = await renameUser(first.user.id, 'captain_1');
        expect(renamed).toEqual({ id: 1, name: 'captain_1', guest: true });
        expect(await authenticateToken(first.token)).toMatchObject({ name: 'captain_1' });

        const registered = await registerEmail('captain@example.com', 'Alice');
        const afterRegister = await renameUser(registered.user.id, 'alice_2');
        expect(afterRegister).toMatchObject({ id: 3, name: 'alice_2', guest: false });
        await expect(renameUser(second.user.id, 'ALICE_2')).rejects.toThrow(/already been taken/i);
        await expect(renameUser(second.user.id, 'ab')).rejects.toThrow(/3-12/);
        await expect(renameUser(second.user.id, 'admin1')).rejects.toThrow(/may not start/i);
        expect(await renameUser(second.user.id, 'guest2')).toMatchObject({ name: 'guest2' });

        await incrementStat([first.user.id, second.user.id], 'started');
        const users = await db.query<{ id: number; is_guest: number; games_started: number }>(
          'SELECT id, is_guest, games_started FROM users ORDER BY id',
        );
        expect(users.map((user) => ({ ...user }))).toEqual([
          { id: 1, is_guest: 1, games_started: 1 },
          { id: 2, is_guest: 1, games_started: 1 },
          { id: 3, is_guest: 0, games_started: 0 },
        ]);
      } finally {
        await db.closeDatabase();
      }
    } finally {
      if (previousUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousUrl;
      }
      if (previousEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousEnv;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });
});
