import type { Policy, Role } from '../../../shared/protocol.js';
import {
  TOTAL_FASCIST_POLICIES,
  TOTAL_LIBERAL_POLICIES,
  rolesForPlayerCount,
} from './constants.js';
import { shuffle, type Random } from './rng.js';

export const createPolicyDeck = (random: Random): Policy[] => {
  const deck: Policy[] = [];
  for (let i = 0; i < TOTAL_FASCIST_POLICIES; i += 1) {
    deck.push('fascist');
  }
  for (let i = 0; i < TOTAL_LIBERAL_POLICIES; i += 1) {
    deck.push('liberal');
  }
  return shuffle(deck, random);
};

export const assignRoles = (playerCount: number, random: Random): Role[] =>
  shuffle(rolesForPlayerCount(playerCount), random);
