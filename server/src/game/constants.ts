import type { Power, Role } from '../../../shared/protocol.js';

export const TOTAL_LIBERAL_POLICIES = 6;
export const TOTAL_FASCIST_POLICIES = 11;
export const LIBERAL_POLICIES_TO_WIN = 5;
export const FASCIST_POLICIES_TO_WIN = 6;
export const VETO_UNLOCK_FASCIST_POLICIES = 5;
export const MAX_FAILED_ELECTIONS = 3;
export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 10;

export interface RoleDistribution {
  liberals: number;
  fascists: number;
}

/** Number of regular fascists (Hitler excluded) for each supported player count. */
export const ROLE_DISTRIBUTION: Record<number, RoleDistribution> = {
  5: { liberals: 3, fascists: 1 },
  6: { liberals: 4, fascists: 1 },
  7: { liberals: 4, fascists: 2 },
  8: { liberals: 5, fascists: 2 },
  9: { liberals: 5, fascists: 3 },
  10: { liberals: 6, fascists: 3 },
};

/**
 * Fascist policy powers, indexed by the number of enacted fascist policies (1-based).
 * A null entry means no power is triggered.
 */
export const FASCIST_POWERS: Record<number, (Power | null)[]> = {
  5: [null, null, 'peek', 'bullet', 'bullet'],
  6: [null, null, 'peek', 'bullet', 'bullet'],
  7: ['investigate', 'investigate', 'election', 'bullet', 'bullet'],
  8: ['investigate', 'investigate', 'election', 'bullet', 'bullet'],
  9: ['investigate', 'investigate', 'election', 'bullet', 'bullet'],
  10: ['investigate', 'investigate', 'election', 'bullet', 'bullet'],
};

export const getPowerForPolicy = (playerCount: number, fascistPolicies: number): Power | null => {
  const powers = FASCIST_POWERS[playerCount];
  if (!powers) {
    return null;
  }
  return powers[fascistPolicies - 1] ?? null;
};

/** Six board slots (five power slots + the sixth fascist policy victory slot). */
export const getPowersBoard = (playerCount: number): (Power | null)[] => {
  const powers = FASCIST_POWERS[playerCount] ?? [];
  return [
    powers[0] ?? null,
    powers[1] ?? null,
    powers[2] ?? null,
    powers[3] ?? null,
    powers[4] ?? null,
    null,
  ];
};

export const isValidPlayerCount = (count: number): boolean => ROLE_DISTRIBUTION[count] != null;

export const rolesForPlayerCount = (count: number): Role[] => {
  const distribution = ROLE_DISTRIBUTION[count];
  if (!distribution) {
    throw new Error(`Unsupported player count: ${count}`);
  }
  const roles: Role[] = [];
  for (let i = 0; i < distribution.liberals; i += 1) {
    roles.push('liberal');
  }
  for (let i = 0; i < distribution.fascists; i += 1) {
    roles.push('fascist');
  }
  roles.push('hitler');
  return roles;
};
