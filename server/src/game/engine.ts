import type {
  GameEvent,
  GameSnapshot,
  LobbySnapshot,
  Party,
  Phase,
  Policy,
  Power,
  PrivateState,
  PublicPlayer,
  Role,
  Winner,
} from '../../../shared/protocol.js';
import {
  FASCIST_POLICIES_TO_WIN,
  LIBERAL_POLICIES_TO_WIN,
  MAX_FAILED_ELECTIONS,
  MAX_PLAYERS,
  VETO_UNLOCK_FASCIST_POLICIES,
  getPowerForPolicy,
  getPowersBoard,
  isValidPlayerCount,
} from './constants.js';
import { assignRoles, createPolicyDeck } from './deck.js';
import { createRandom, randomInt, shuffle, type Random } from './rng.js';

export class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameError';
  }
}

interface EnginePlayer {
  uid: number;
  name: string;
  index: number;
  role: Role;
  alive: boolean;
  connected: boolean;
  quit: boolean;
  investigated: boolean;
  knowledge: Map<number, Party>;
}

export interface GameEngineOptions {
  gid: string;
  maxPlayers?: number;
  minPlayers?: number;
  random?: Random;
  /** Deterministic seed, useful for tests and replays. */
  seed?: string;
}

const now = (): number => Date.now();

const emptyPrivateState = (): PrivateState => ({
  role: 'liberal',
  party: 'liberal',
  teammates: [],
  hitlerUid: null,
  investigated: [],
  knownParties: [],
  hand: null,
  peek: null,
});

export class GameEngine {
  readonly gid: string;
  readonly maxPlayers: number;
  readonly minPlayers: number;

  phase: Phase = 'lobby';
  started = false;
  finished = false;

  players: EnginePlayer[] = [];

  presidentIndex = 0;
  chancellorIndex: number | null = null;
  presidentElect: number | null = null;
  chancellorElect: number | null = null;

  electionTracker = 0;
  enactedLiberal = 0;
  enactedFascist = 0;

  deck: Policy[] = [];
  discard: Policy[] = [];
  currentPolicies: Policy[] = [];

  power: Power | null = null;
  specialPresident: number | null = null;
  private peekResult: Policy[] | null = null;
  private peekForUid: number | null = null;

  votes = new Map<number, boolean>();

  winner: Winner | null = null;
  winMethod: string | null = null;

  autoStartAt: number | null = null;

  history: GameEvent[] = [];

  private readonly random: Random;

  constructor(options: GameEngineOptions) {
    this.gid = options.gid;
    this.maxPlayers = options.maxPlayers ?? MAX_PLAYERS;
    this.minPlayers = options.minPlayers ?? 5;
    this.random = options.random ?? createRandom(options.seed);
  }

  // ---------------------------------------------------------------------------
  // Lobby
  // ---------------------------------------------------------------------------

  addPlayer(uid: number, name: string): void {
    if (this.started) {
      throw new GameError('The game has already started');
    }
    if (this.players.length >= this.maxPlayers) {
      throw new GameError('The game is full');
    }
    const existing = this.players.find((player) => player.uid === uid);
    if (existing) {
      existing.name = name;
      existing.connected = true;
      return;
    }
    this.players.push({
      uid,
      name,
      index: this.players.length,
      role: 'liberal',
      alive: true,
      connected: true,
      quit: false,
      investigated: false,
      knowledge: new Map(),
    });
  }

  leaveLobby(uid: number): boolean {
    if (this.started) {
      return false;
    }
    const before = this.players.length;
    this.players = this.players.filter((player) => player.uid !== uid);
    this.players.forEach((player, index) => {
      player.index = index;
    });
    return this.players.length !== before;
  }

  setConnected(uid: number, connected: boolean): void {
    const player = this.getPlayerByUid(uid);
    if (player) {
      player.connected = connected;
    }
  }

  getPlayerByUid(uid: number): EnginePlayer | undefined {
    return this.players.find((player) => player.uid === uid);
  }

  renamePlayer(uid: number, name: string): boolean {
    const player = this.getPlayerByUid(uid);
    if (!player) {
      return false;
    }
    player.name = name;
    return true;
  }

  getPlayerByIndex(index: number | null): EnginePlayer | undefined {
    if (index == null) {
      return undefined;
    }
    return this.players[index];
  }

  get president(): EnginePlayer | undefined {
    return this.players[this.presidentIndex];
  }

  get chancellor(): EnginePlayer | undefined {
    return this.getPlayerByIndex(this.chancellorIndex);
  }

  aliveCount(): number {
    return this.players.filter((player) => player.alive).length;
  }

  private alivePlayers(): EnginePlayer[] {
    return this.players.filter((player) => player.alive);
  }

  canStart(): boolean {
    const count = this.players.length;
    return (
      !this.started &&
      count >= this.minPlayers &&
      count <= this.maxPlayers &&
      isValidPlayerCount(count)
    );
  }

  isFull(): boolean {
    return this.players.length >= this.maxPlayers;
  }

  isOpen(): boolean {
    return !this.started && !this.isFull();
  }

  canVeto(): boolean {
    return this.enactedFascist >= VETO_UNLOCK_FASCIST_POLICIES;
  }

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------

  start(): void {
    if (this.started) {
      throw new GameError('The game has already started');
    }
    if (!this.canStart()) {
      throw new GameError(`A game needs between ${this.minPlayers} and ${this.maxPlayers} players`);
    }

    this.started = true;
    this.autoStartAt = null;

    const roles = assignRoles(this.players.length, this.random);
    this.players.forEach((player, index) => {
      player.role = roles[index] as Role;
      player.alive = true;
      player.quit = false;
      player.investigated = false;
      player.knowledge.clear();
    });

    this.deck = createPolicyDeck(this.random);
    this.discard = [];
    this.currentPolicies = [];
    this.enactedLiberal = 0;
    this.enactedFascist = 0;
    this.electionTracker = 0;
    this.presidentIndex = randomInt(this.random, this.players.length);
    this.chancellorIndex = null;
    this.presidentElect = null;
    this.chancellorElect = null;
    this.power = null;
    this.specialPresident = null;
    this.votes.clear();
    this.phase = 'chancellor';
    this.history.push({ type: 'game-start', at: now() });
  }

  // ---------------------------------------------------------------------------
  // Turn actions
  // ---------------------------------------------------------------------------

  chooseChancellor(actorUid: number, targetUid: number): void {
    if (this.phase !== 'chancellor') {
      throw new GameError('Not the chancellor selection phase');
    }
    const president = this.president;
    if (!president || president.uid !== actorUid || !president.alive) {
      throw new GameError('Only the current president can choose a chancellor');
    }
    const target = this.getPlayerByUid(targetUid);
    if (!target || !target.alive) {
      throw new GameError('Invalid chancellor candidate');
    }
    if (target.uid === president.uid) {
      throw new GameError('The president cannot choose themselves');
    }
    if (this.chancellorElect != null && target.index === this.chancellorElect) {
      throw new GameError('The previous chancellor is term-limited');
    }
    if (
      this.players.length > 5 &&
      this.presidentElect != null &&
      target.index === this.presidentElect
    ) {
      throw new GameError('The previous president is term-limited');
    }

    this.chancellorIndex = target.index;
    this.votes.clear();
    this.phase = 'voting';
    this.history.push({
      type: 'chancellor-chosen',
      at: now(),
      president: president.uid,
      chancellor: target.uid,
    });
  }

  vote(actorUid: number, up: boolean): boolean {
    if (this.phase !== 'voting') {
      throw new GameError('Not the voting phase');
    }
    const player = this.getPlayerByUid(actorUid);
    if (!player || !player.alive) {
      throw new GameError('Only living players can vote');
    }
    this.votes.set(actorUid, up);
    if (this.votes.size >= this.aliveCount()) {
      this.resolveVote();
      return true;
    }
    return false;
  }

  private resolveVote(): void {
    const alive = this.alivePlayers();
    const votes = alive.map((player) => ({
      uid: player.uid,
      up: this.votes.get(player.uid) === true,
    }));
    const supportCount = votes.filter((vote) => vote.up).length;
    const elected = supportCount > Math.floor(alive.length / 2);

    this.history.push({ type: 'vote', at: now(), votes, elected });

    if (!elected) {
      this.failedElection();
      return;
    }

    this.presidentElect = this.presidentIndex;
    this.chancellorElect = this.chancellorIndex;
    const chancellor = this.chancellor;
    if (this.enactedFascist >= 3 && chancellor?.role === 'hitler') {
      this.finish('fascist', 'hitler');
      return;
    }

    this.currentPolicies = this.drawCards(3);
    this.phase = 'president-discard';
  }

  discardPolicy(actorUid: number, index: number): void {
    if (this.phase !== 'president-discard') {
      throw new GameError('Not the president discard phase');
    }
    const president = this.president;
    if (!president || president.uid !== actorUid) {
      throw new GameError('Only the president can discard a policy');
    }
    if (!Number.isInteger(index) || index < 0 || index >= this.currentPolicies.length) {
      throw new GameError('Invalid policy index');
    }
    const [discarded] = this.currentPolicies.splice(index, 1);
    if (discarded) {
      this.discard.push(discarded);
    }
    this.history.push({ type: 'policy-discarded', at: now(), uid: actorUid });
    this.phase = 'chancellor-enact';
  }

  enactPolicy(actorUid: number, index: number): void {
    if (this.phase !== 'chancellor-enact') {
      throw new GameError('Not the chancellor enact phase');
    }
    const chancellor = this.chancellor;
    if (!chancellor || chancellor.uid !== actorUid) {
      throw new GameError('Only the chancellor can enact a policy');
    }
    if (!Number.isInteger(index) || index < 0 || index >= this.currentPolicies.length) {
      throw new GameError('Invalid policy index');
    }
    const [policy] = this.currentPolicies.splice(index, 1);
    this.discard.push(...this.currentPolicies);
    this.currentPolicies = [];
    if (!policy) {
      throw new GameError('No policy to enact');
    }
    this.enact(policy, actorUid, false);
  }

  requestVeto(actorUid: number): void {
    if (this.phase !== 'chancellor-enact') {
      throw new GameError('Veto can only be requested after the president discards');
    }
    const chancellor = this.chancellor;
    if (!chancellor || chancellor.uid !== actorUid) {
      throw new GameError('Only the chancellor can request a veto');
    }
    if (!this.canVeto()) {
      throw new GameError('Veto power is not unlocked yet');
    }
    this.phase = 'veto-request';
    this.history.push({ type: 'veto-requested', at: now(), chancellor: actorUid });
  }

  resolveVeto(actorUid: number, accept: boolean): void {
    if (this.phase !== 'veto-request') {
      throw new GameError('No pending veto request');
    }
    const president = this.president;
    if (!president || president.uid !== actorUid) {
      throw new GameError('Only the president can resolve a veto');
    }
    if (accept) {
      this.discard.push(...this.currentPolicies);
      this.currentPolicies = [];
      this.history.push({ type: 'veto-accepted', at: now() });
      this.reshuffleIfNeeded();
      this.failedElection();
    } else {
      this.history.push({ type: 'veto-overridden', at: now() });
      this.phase = 'chancellor-enact';
    }
  }

  usePower(actorUid: number, targetUid?: number): void {
    if (this.phase !== 'power' || !this.power) {
      throw new GameError('No power to use');
    }
    const president = this.president;
    if (!president || president.uid !== actorUid) {
      throw new GameError('Only the president can use the power');
    }
    const power = this.power;

    if (power === 'peek') {
      if (this.peekResult) {
        this.peekResult = null;
        this.peekForUid = null;
        this.advanceTurn();
        return;
      }
      this.peekResult = this.peekTop(3);
      this.peekForUid = actorUid;
      this.history.push({ type: 'power', at: now(), power: 'peek', by: actorUid });
      return;
    }

    if (targetUid == null) {
      throw new GameError('This power requires a target player');
    }
    const target = this.getPlayerByUid(targetUid);
    if (!target || !target.alive) {
      throw new GameError('Invalid target player');
    }

    if (power === 'investigate') {
      if (target.uid === actorUid) {
        throw new GameError('You cannot investigate yourself');
      }
      if (target.investigated) {
        throw new GameError('This player has already been investigated');
      }
      target.investigated = true;
      const party: Party = target.role === 'liberal' ? 'liberal' : 'fascist';
      president.knowledge.set(target.uid, party);
      this.history.push({
        type: 'power',
        at: now(),
        power: 'investigate',
        by: actorUid,
        target: target.uid,
      });
      this.advanceTurn();
      return;
    }

    if (power === 'election') {
      if (target.uid === actorUid) {
        throw new GameError('Choose another player for the special election');
      }
      this.specialPresident = target.index;
      this.history.push({
        type: 'power',
        at: now(),
        power: 'election',
        by: actorUid,
        target: target.uid,
      });
      this.advanceTurn();
      return;
    }

    if (power === 'bullet') {
      if (target.uid === actorUid) {
        throw new GameError('You cannot shoot yourself');
      }
      const wasHitler = target.role === 'hitler';
      target.alive = false;
      this.history.push({
        type: 'power',
        at: now(),
        power: 'bullet',
        by: actorUid,
        target: target.uid,
      });
      if (wasHitler) {
        this.finish('liberal', 'hitler');
        return;
      }
      if (this.aliveCount() <= 2) {
        this.finish(null, 'remaining');
        return;
      }
      this.advanceTurn();
    }
  }

  recordChat(actorUid: number, message: string): Extract<GameEvent, { type: 'chat' }> {
    const player = this.getPlayerByUid(actorUid);
    if (!player) {
      throw new GameError('Unknown player');
    }
    const event: Extract<GameEvent, { type: 'chat' }> = {
      type: 'chat',
      at: now(),
      uid: player.uid,
      name: player.name,
      message,
    };
    this.history.push(event);
    return event;
  }

  quit(actorUid: number): boolean {
    const player = this.getPlayerByUid(actorUid);
    if (!player || !player.alive || player.quit) {
      return false;
    }
    const wasPresident = this.presidentIndex === player.index;
    const wasChancellor = this.chancellorIndex === player.index;
    const wasHitler = player.role === 'hitler';

    player.quit = true;
    player.alive = false;
    player.connected = false;
    this.history.push({ type: 'player-left', at: now(), uid: player.uid, hitler: wasHitler });

    if (wasHitler) {
      this.finish('liberal', 'hitler quit');
      return true;
    }
    if (this.aliveCount() <= 2) {
      this.finish(null, 'remaining');
      return true;
    }
    if (wasPresident || wasChancellor) {
      this.advanceTurn();
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Internal engine
  // ---------------------------------------------------------------------------

  private advanceTurn(): void {
    this.currentPolicies = [];
    this.power = null;
    this.peekResult = null;
    this.peekForUid = null;
    this.chancellorIndex = null;
    this.votes.clear();

    if (this.finished) {
      return;
    }

    if (this.specialPresident != null) {
      this.presidentIndex = this.specialPresident;
      this.specialPresident = null;
    } else {
      let next = this.presidentIndex;
      for (let attempts = 0; attempts < this.players.length; attempts += 1) {
        next = (next + 1) % this.players.length;
        if (this.players[next]?.alive) {
          break;
        }
      }
      this.presidentIndex = next;
    }
    this.phase = 'chancellor';
  }

  private failedElection(): void {
    this.electionTracker += 1;
    if (this.electionTracker >= MAX_FAILED_ELECTIONS) {
      this.electionTracker = 0;
      this.presidentElect = null;
      this.chancellorElect = null;
      this.reshuffleIfNeeded();
      const [forced] = this.drawCards(1);
      if (!forced) {
        this.advanceTurn();
        return;
      }
      this.history.push({ type: 'forced-policy', at: now(), policy: forced });
      this.enact(forced, null, true);
      return;
    }
    this.advanceTurn();
  }

  private enact(policy: Policy, actorUid: number | null, forced: boolean): void {
    this.electionTracker = 0;
    this.history.push({
      type: 'policy-enacted',
      at: now(),
      policy,
      uid: actorUid ?? -1,
    });

    if (policy === 'liberal') {
      this.enactedLiberal += 1;
      if (this.enactedLiberal >= LIBERAL_POLICIES_TO_WIN) {
        this.finish('liberal', 'policy');
        return;
      }
    } else {
      this.enactedFascist += 1;
      if (this.enactedFascist >= FASCIST_POLICIES_TO_WIN) {
        this.finish('fascist', 'policy');
        return;
      }
      if (!forced) {
        const nextPower = getPowerForPolicy(this.players.length, this.enactedFascist);
        if (nextPower) {
          this.reshuffleIfNeeded();
          this.power = nextPower;
          this.phase = 'power';
          return;
        }
      }
    }
    if (!forced) {
      this.reshuffleIfNeeded();
    }
    this.advanceTurn();
  }

  private finish(winner: Winner | null, method: string): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.winner = winner;
    this.winMethod = method;
    this.phase = 'finished';
    this.currentPolicies = [];
    this.power = null;
    this.peekResult = null;
    this.peekForUid = null;
    this.history.push({ type: 'game-over', at: now(), winner, method });
  }

  private reshuffle(): void {
    this.deck = shuffle([...this.deck, ...this.discard], this.random);
    this.discard = [];
  }

  /**
   * Official rule: if fewer than three policies remain at the end of a
   * legislative session, shuffle them together with the discard pile.
   */
  private reshuffleIfNeeded(): void {
    if (this.deck.length < 3 && this.discard.length > 0) {
      this.reshuffle();
    }
  }

  private ensureDeck(minimum: number): void {
    if (this.deck.length < minimum && this.discard.length > 0) {
      this.reshuffle();
    }
  }

  private drawCards(count: number): Policy[] {
    this.ensureDeck(count);
    return this.deck.splice(0, count);
  }

  private peekTop(count: number): Policy[] {
    this.ensureDeck(count);
    return this.deck.slice(0, count);
  }

  // ---------------------------------------------------------------------------
  // Serialization
  // ---------------------------------------------------------------------------

  private privateStateFor(player: EnginePlayer): PrivateState {
    const teammates: number[] = [];
    if (player.role === 'fascist') {
      for (const other of this.players) {
        if (other.uid !== player.uid && (other.role === 'fascist' || other.role === 'hitler')) {
          teammates.push(other.uid);
        }
      }
    } else if (player.role === 'hitler' && this.players.length <= 6) {
      for (const other of this.players) {
        if (other.role === 'fascist') {
          teammates.push(other.uid);
        }
      }
    }

    const knownParties = [...player.knowledge.entries()].map(([uid, party]) => ({ uid, party }));
    const investigated = this.players
      .filter((other) => other.investigated)
      .map((other) => other.uid);
    const hitler = this.players.find((other) => other.role === 'hitler');

    return {
      role: player.role,
      party: player.role === 'liberal' ? 'liberal' : 'fascist',
      teammates,
      hitlerUid: player.role === 'liberal' ? null : (hitler?.uid ?? null),
      investigated,
      knownParties,
      hand: null,
      peek: null,
    };
  }

  snapshotFor(uid: number): GameSnapshot {
    const player = this.getPlayerByUid(uid);
    const you = player ? this.privateStateFor(player) : emptyPrivateState();

    if (player && this.currentPolicies.length > 0) {
      const isPresident = this.president?.uid === uid && this.phase === 'president-discard';
      const isChancellor =
        this.chancellor?.uid === uid &&
        (this.phase === 'chancellor-enact' || this.phase === 'veto-request');
      if (isPresident || isChancellor) {
        you.hand = [...this.currentPolicies];
      }
    }
    if (this.peekResult && this.peekForUid === uid) {
      you.peek = [...this.peekResult];
    }

    const publicPlayers: PublicPlayer[] = this.players.map((enginePlayer) => ({
      uid: enginePlayer.uid,
      name: enginePlayer.name,
      index: enginePlayer.index,
      alive: enginePlayer.alive,
      connected: enginePlayer.connected,
    }));

    return {
      gid: this.gid,
      phase: this.phase,
      started: this.started,
      finished: this.finished,
      maxPlayers: this.maxPlayers,
      players: publicPlayers,
      presidentIndex: this.presidentIndex,
      chancellorIndex: this.chancellorIndex,
      presidentElect: this.presidentElect,
      chancellorElect: this.chancellorElect,
      electionTracker: this.electionTracker,
      enactedLiberal: this.enactedLiberal,
      enactedFascist: this.enactedFascist,
      deckSize: this.deck.length,
      discardSize: this.discard.length,
      powers: getPowersBoard(this.players.length),
      vetoUnlocked: this.canVeto(),
      power: this.power,
      startTime: this.autoStartAt,
      winner: this.winner,
      winMethod: this.winMethod,
      votedUids: [...this.votes.keys()],
      revealedRoles: this.finished
        ? this.players.map((enginePlayer) => ({ uid: enginePlayer.uid, role: enginePlayer.role }))
        : null,
      history: this.history,
      you,
    };
  }

  lobbySnapshot(): LobbySnapshot {
    return {
      gid: this.gid,
      started: false,
      maxPlayers: this.maxPlayers,
      players: this.players.map((player) => ({
        uid: player.uid,
        name: player.name,
        index: player.index,
      })),
      startTime: this.autoStartAt,
      minPlayers: this.minPlayers,
    };
  }
}
