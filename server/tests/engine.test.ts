import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine.js';
import { createPolicyDeck } from '../src/game/deck.js';
import { createRandom } from '../src/game/rng.js';
import { rolesForPlayerCount } from '../src/game/constants.js';

const makeEngine = (count: number, seed = 'test-seed'): GameEngine => {
  const engine = new GameEngine({ gid: 'test-game', minPlayers: 5, maxPlayers: 10, seed });
  for (let i = 0; i < count; i += 1) {
    engine.addPlayer(i + 1, `player${i + 1}`);
  }
  engine.start();
  return engine;
};

describe('deck', () => {
  it('contains 11 fascist and 6 liberal policies', () => {
    const deck = createPolicyDeck(createRandom('deck'));
    expect(deck.filter((policy) => policy === 'fascist')).toHaveLength(11);
    expect(deck.filter((policy) => policy === 'liberal')).toHaveLength(6);
  });
});

describe('role distribution', () => {
  it.each([
    [5, 3, 1],
    [6, 4, 1],
    [7, 4, 2],
    [8, 5, 2],
    [9, 5, 3],
    [10, 6, 3],
  ])('assigns the correct roles for %i players', (count, liberals, fascists) => {
    const roles = rolesForPlayerCount(count);
    expect(roles.filter((role) => role === 'liberal')).toHaveLength(liberals);
    expect(roles.filter((role) => role === 'fascist')).toHaveLength(fascists);
    expect(roles.filter((role) => role === 'hitler')).toHaveLength(1);
    expect(roles).toHaveLength(count);
  });
});

describe('GameEngine', () => {
  it('starts a game with the expected number of players and a full deck', () => {
    const engine = makeEngine(7);
    expect(engine.started).toBe(true);
    expect(engine.phase).toBe('chancellor');
    expect(engine.players).toHaveLength(7);
    expect(engine.deck).toHaveLength(17);
    expect(engine.aliveCount()).toBe(7);
  });

  it('lets the president pick a chancellor and moves to voting', () => {
    const engine = makeEngine(7);
    engine.presidentIndex = 0;
    const president = engine.players[0]!;
    const target = engine.players[1]!;
    engine.chooseChancellor(president.uid, target.uid);
    expect(engine.phase).toBe('voting');
    expect(engine.chancellorIndex).toBe(target.index);
  });

  it('rejects a chancellor candidate who is the president', () => {
    const engine = makeEngine(7);
    engine.presidentIndex = 0;
    const president = engine.players[0]!;
    expect(() => engine.chooseChancellor(president.uid, president.uid)).toThrow();
  });

  it('elects a government and deals three policies to the president', () => {
    const engine = makeEngine(7);
    engine.presidentIndex = 0;
    const president = engine.players[0]!;
    const target = engine.players[1]!;
    engine.chooseChancellor(president.uid, target.uid);

    for (const player of engine.players.filter((p) => p.alive)) {
      engine.vote(player.uid, true);
    }

    expect(engine.phase).toBe('president-discard');
    expect(engine.currentPolicies).toHaveLength(3);
    const snapshot = engine.snapshotFor(president.uid);
    expect(snapshot.you.hand).toHaveLength(3);
  });

  it('enacts the top policy after three failed elections', () => {
    const engine = makeEngine(7);
    for (let round = 0; round < 3; round += 1) {
      const president = engine.president!;
      const target = engine.players.find((player) => player.alive && player.uid !== president.uid)!;
      engine.chooseChancellor(president.uid, target.uid);
      for (const player of engine.players.filter((p) => p.alive)) {
        engine.vote(player.uid, false);
      }
    }
    expect(engine.electionTracker).toBe(0);
    expect(engine.enactedLiberal + engine.enactedFascist).toBe(1);
  });

  it('reshuffles remaining policies with the discard pile at the end of a session', () => {
    const engine = makeEngine(5);
    engine.enactedLiberal = 4;
    engine.enactedFascist = 1;
    engine.deck = ['fascist', 'fascist', 'fascist'];
    engine.discard = [
      'liberal',
      'liberal',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
    ];
    engine.presidentIndex = 0;
    const president = engine.players[0]!;
    const chancellor = engine.players[1]!;

    engine.chooseChancellor(president.uid, chancellor.uid);
    for (const player of engine.players.filter((p) => p.alive)) {
      engine.vote(player.uid, true);
    }
    engine.discardPolicy(president.uid, 0);
    engine.enactPolicy(chancellor.uid, 0);

    expect(engine.finished).toBe(false);
    expect(engine.enactedFascist).toBe(2);
    expect(engine.deck).toHaveLength(11);
    expect(engine.discard).toHaveLength(0);

    const remaining = [...engine.deck];
    expect(remaining.filter((policy) => policy === 'liberal')).toHaveLength(2);
    expect(remaining.filter((policy) => policy === 'fascist')).toHaveLength(9);
  });

  it('reshuffles before revealing the forced policy after three failed elections', () => {
    const engine = makeEngine(5);
    engine.electionTracker = 2;
    engine.deck = ['liberal', 'liberal'];
    engine.discard = ['fascist', 'fascist', 'fascist'];
    engine.presidentIndex = 0;
    const president = engine.players[0]!;
    const target = engine.players[1]!;

    engine.chooseChancellor(president.uid, target.uid);
    for (const player of engine.players.filter((p) => p.alive)) {
      engine.vote(player.uid, false);
    }

    expect(engine.enactedLiberal + engine.enactedFascist).toBe(1);
    expect(engine.discard).toHaveLength(0);
    expect(engine.deck).toHaveLength(4);
  });

  it('draws a full three-policy session even when fewer than three remain', () => {
    const engine = makeEngine(5);
    engine.enactedLiberal = 3;
    engine.enactedFascist = 2;
    engine.deck = ['liberal', 'fascist'];
    engine.discard = [
      'liberal',
      'liberal',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
      'fascist',
    ];
    engine.presidentIndex = 0;
    const president = engine.players[0]!;
    const target = engine.players[1]!;

    engine.chooseChancellor(president.uid, target.uid);
    for (const player of engine.players.filter((p) => p.alive)) {
      engine.vote(player.uid, true);
    }

    expect(engine.phase).toBe('president-discard');
    expect(engine.currentPolicies).toHaveLength(3);
  });

  it('declares a fascist policy victory at six fascist policies', () => {
    const engine = makeEngine(7);
    engine.enactedFascist = 5;
    engine.phase = 'chancellor-enact';
    engine.chancellorIndex = 1;
    engine.currentPolicies = ['fascist'];
    engine.enactPolicy(engine.players[1]!.uid, 0);

    expect(engine.finished).toBe(true);
    expect(engine.winner).toBe('fascist');
    expect(engine.winMethod).toBe('policy');
  });

  it('declares a liberal policy victory at five liberal policies', () => {
    const engine = makeEngine(7);
    engine.enactedLiberal = 4;
    engine.phase = 'chancellor-enact';
    engine.chancellorIndex = 1;
    engine.currentPolicies = ['liberal'];
    engine.enactPolicy(engine.players[1]!.uid, 0);

    expect(engine.finished).toBe(true);
    expect(engine.winner).toBe('liberal');
    expect(engine.winMethod).toBe('policy');
  });

  it('lets fascists win when Hitler is elected after three fascist policies', () => {
    const engine = makeEngine(7);
    engine.enactedFascist = 3;
    const hitler = engine.players.find((player) => player.role === 'hitler')!;
    const president = engine.players.find((player) => player.role !== 'hitler')!;
    engine.presidentIndex = president.index;
    engine.phase = 'chancellor';

    engine.chooseChancellor(president.uid, hitler.uid);
    for (const player of engine.players.filter((p) => p.alive)) {
      engine.vote(player.uid, true);
    }

    expect(engine.finished).toBe(true);
    expect(engine.winner).toBe('fascist');
    expect(engine.winMethod).toBe('hitler');
  });

  it('lets liberals win by shooting Hitler', () => {
    const engine = makeEngine(7);
    const hitler = engine.players.find((player) => player.role === 'hitler')!;
    const president = engine.players.find((player) => player.role !== 'hitler')!;
    engine.presidentIndex = president.index;
    engine.phase = 'power';
    engine.power = 'bullet';

    engine.usePower(president.uid, hitler.uid);

    expect(engine.finished).toBe(true);
    expect(engine.winner).toBe('liberal');
    expect(engine.winMethod).toBe('hitler');
    expect(engine.getPlayerByUid(hitler.uid)?.alive).toBe(false);
  });

  it('marks an investigated player and records the party for the president', () => {
    const engine = makeEngine(7);
    const president = engine.players[0]!;
    const target = engine.players[1]!;
    engine.presidentIndex = president.index;
    engine.phase = 'power';
    engine.power = 'investigate';

    engine.usePower(president.uid, target.uid);

    expect(engine.getPlayerByUid(target.uid)?.investigated).toBe(true);
    const snapshot = engine.snapshotFor(president.uid);
    expect(snapshot.you.knownParties.map((entry) => entry.uid)).toContain(target.uid);
  });

  it('unlocks and accepts a veto after five fascist policies', () => {
    const engine = makeEngine(7);
    engine.enactedFascist = 5;
    engine.phase = 'chancellor-enact';
    engine.presidentIndex = 0;
    engine.chancellorIndex = 1;
    engine.currentPolicies = ['liberal', 'fascist'];

    engine.requestVeto(engine.players[1]!.uid);
    expect(engine.phase).toBe('veto-request');

    engine.resolveVeto(engine.players[0]!.uid, true);
    expect(engine.electionTracker).toBe(1);
    expect(engine.discard).toHaveLength(2);
  });

  it('advances to the next living president, skipping dead players', () => {
    const engine = makeEngine(7);
    const president = engine.players.find((player) => player.role !== 'hitler')!;
    engine.presidentIndex = president.index;

    const deadIndex = (president.index + 1) % engine.players.length;
    const expectedIndex = (deadIndex + 1) % engine.players.length;
    engine.players[deadIndex]!.alive = false;

    engine.quit(president.uid);

    expect(engine.presidentIndex).toBe(expectedIndex);
  });
});
