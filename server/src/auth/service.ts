import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { AuthResult, PublicUser } from '../../../shared/protocol.js';
import { query, queryOne } from '../db/pool.js';
import { logger } from '../logger.js';
import { getMailer } from './mailer.js';
import { generatePasscode, generateToken, hashSecret, hashToken, verifySecret } from './crypto.js';

const PASSCODE_TTL_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PASSCODE_ATTEMPTS = 5;

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

interface UserRow {
  id: number;
  name: string;
  email: string;
  is_guest: boolean;
}

interface UserWithPasscodeRow extends UserRow {
  passcode_hash: string | null;
  passcode_expires: Date | null;
  passcode_attempts: number;
}

const toPublicUser = (row: UserRow): PublicUser => ({
  id: row.id,
  name: row.name,
  guest: row.is_guest,
});

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const nameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_]{3,12}$/, 'Name must be 3-12 letters, numbers or underscores');

export const passcodeSchema = z.string().regex(/^\d{6}$/, 'Passcode must be 6 digits');

const assertAllowedName = (name: string): void => {
  const lowercase = name.toLowerCase();
  for (const prefix of ['guest', 'admin', 'mod', 'system']) {
    if (lowercase.startsWith(prefix)) {
      throw new AuthError(`A username may not start with "${prefix}"`);
    }
  }
};

const issueToken = async (userId: number): Promise<string> => {
  const token = generateToken();
  const expires = new Date(Date.now() + TOKEN_TTL_MS);
  await query(
    `UPDATE users
        SET auth_token_hash = $1, auth_token_expires = $2, last_seen_at = now(), updated_at = now()
      WHERE id = $3`,
    [hashToken(token), expires, userId],
  );
  return token;
};

const createPasscode = async (row: UserRow): Promise<void> => {
  const passcode = generatePasscode();
  const expires = new Date(Date.now() + PASSCODE_TTL_MS);
  await query(
    `UPDATE users
        SET passcode_hash = $1, passcode_expires = $2, passcode_attempts = 0, updated_at = now()
      WHERE id = $3`,
    [hashSecret(passcode), expires, row.id],
  );
  const mailer = await getMailer();
  await mailer.sendPasscode(row.email, row.name, passcode);
};

export const loginGuest = async (): Promise<AuthResult> => {
  const email = `guest-${randomBytes(8).toString('hex')}@guest.local`;
  const inserted = await queryOne<UserRow>(
    `INSERT INTO users (email, is_guest) VALUES ($1, true) RETURNING id, email, is_guest, name`,
    [email],
  );
  if (!inserted) {
    throw new AuthError('Could not create guest account', 500);
  }
  const name = `guest${inserted.id}`;
  await query(`UPDATE users SET name = $1, updated_at = now() WHERE id = $2`, [name, inserted.id]);
  const token = await issueToken(inserted.id);
  return { token, user: { id: inserted.id, name, guest: true } };
};

export const startEmailLogin = async (email: string): Promise<{ registered: boolean }> => {
  const row = await queryOne<UserRow>(
    `SELECT id, name, email, is_guest FROM users WHERE lower(email) = $1`,
    [email],
  );
  if (!row || row.is_guest) {
    return { registered: false };
  }
  await createPasscode(row);
  return { registered: true };
};

export const registerEmail = async (email: string, name: string): Promise<AuthResult> => {
  assertAllowedName(name);

  const existing = await queryOne<{ email: string; name: string | null }>(
    `SELECT email, name FROM users WHERE lower(email) = $1 OR lower(name) = lower($2) LIMIT 1`,
    [email, name],
  );
  if (existing) {
    const field = existing.email.toLowerCase() === email ? 'email' : 'username';
    throw new AuthError(`This ${field} has already been taken`);
  }

  const inserted = await queryOne<UserRow>(
    `INSERT INTO users (email, name, is_guest) VALUES ($1, $2, false)
       RETURNING id, name, email, is_guest`,
    [email, name],
  );
  if (!inserted) {
    throw new AuthError('Could not create account', 500);
  }
  const token = await issueToken(inserted.id);
  logger.info(`Registered user ${name} (${email})`);
  return { token, user: toPublicUser(inserted) };
};

export const verifyPasscode = async (email: string, passcode: string): Promise<AuthResult> => {
  const row = await queryOne<UserWithPasscodeRow>(
    `SELECT id, name, email, is_guest, passcode_hash, passcode_expires, passcode_attempts
       FROM users WHERE lower(email) = $1`,
    [email],
  );
  if (!row) {
    throw new AuthError('Invalid email or passcode');
  }
  if (row.passcode_attempts >= MAX_PASSCODE_ATTEMPTS) {
    throw new AuthError('Too many attempts. Request a new passcode.');
  }
  if (!row.passcode_expires || row.passcode_expires.getTime() < Date.now()) {
    throw new AuthError('Passcode expired. Request a new one.');
  }
  if (!verifySecret(passcode, row.passcode_hash)) {
    await query(
      `UPDATE users SET passcode_attempts = passcode_attempts + 1, updated_at = now() WHERE id = $1`,
      [row.id],
    );
    throw new AuthError('Passcode incorrect');
  }

  await query(
    `UPDATE users SET passcode_hash = NULL, passcode_expires = NULL, passcode_attempts = 0 WHERE id = $1`,
    [row.id],
  );
  const token = await issueToken(row.id);
  return { token, user: toPublicUser(row) };
};

export const authenticateToken = async (token: string): Promise<PublicUser | null> => {
  if (!token || token.length > 128) {
    return null;
  }
  const row = await queryOne<UserRow>(
    `SELECT id, name, email, is_guest
       FROM users
      WHERE auth_token_hash = $1 AND auth_token_expires > now()`,
    [hashToken(token)],
  );
  if (!row) {
    return null;
  }
  await query(`UPDATE users SET last_seen_at = now() WHERE id = $1`, [row.id]);
  return toPublicUser(row);
};

export const incrementStat = async (
  userIds: number[],
  stat: 'started' | 'finished' | 'quit',
): Promise<void> => {
  if (userIds.length === 0) {
    return;
  }
  await query(
    `UPDATE users SET games_${stat} = games_${stat} + 1, updated_at = now() WHERE id = ANY($1::bigint[])`,
    [userIds],
  );
};
