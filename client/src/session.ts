import type { PublicUser } from '@shared/protocol';

const TOKEN_KEY = 'sh.token';
const USER_KEY = 'sh.user';

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);

export const getUser = (): PublicUser | null => {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as PublicUser;
  } catch {
    return null;
  }
};

export const saveSession = (token: string, user: PublicUser): void => {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const clearSession = (): void => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
};
