export type Policy = 'liberal' | 'fascist';

export type Role = 'liberal' | 'fascist' | 'hitler';

export type Party = 'liberal' | 'fascist';

export type Power = 'peek' | 'investigate' | 'election' | 'bullet';

export type Winner = 'liberal' | 'fascist';

export type Phase =
  | 'lobby'
  | 'chancellor'
  | 'voting'
  | 'president-discard'
  | 'chancellor-enact'
  | 'veto-request'
  | 'power'
  | 'finished';

export interface PublicUser {
  id: number;
  name: string;
  guest: boolean;
}

export interface PublicPlayer {
  uid: number;
  name: string;
  index: number;
  alive: boolean;
  connected: boolean;
}

export interface VoteRecord {
  uid: number;
  up: boolean;
}

export type GameEvent =
  | { type: 'game-start'; at: number }
  | { type: 'chat'; at: number; uid: number; name: string; message: string }
  | { type: 'chancellor-chosen'; at: number; president: number; chancellor: number }
  | { type: 'vote'; at: number; votes: VoteRecord[]; elected: boolean }
  | { type: 'policy-discarded'; at: number; uid: number }
  | { type: 'policy-enacted'; at: number; policy: Policy; uid: number }
  | {
      type: 'power';
      at: number;
      power: Power;
      by: number;
      target?: number;
      result?: Policy;
    }
  | { type: 'veto-requested'; at: number; chancellor: number }
  | { type: 'veto-accepted'; at: number }
  | { type: 'veto-overridden'; at: number }
  | { type: 'forced-policy'; at: number; policy: Policy }
  | { type: 'player-left'; at: number; uid: number; hitler: boolean }
  | { type: 'game-over'; at: number; winner: Winner | null; method: string };

export interface PrivateState {
  role: Role;
  party: Party;
  /** Other fascists known to this player (empty for liberals and, in 7+ player games, for Hitler). */
  teammates: number[];
  /** The uid of Hitler, known to fascists (null for liberals). */
  hitlerUid: number | null;
  /** Uids of players already investigated (cannot be investigated again). */
  investigated: number[];
  /** Party affiliations this player learned through investigations. */
  knownParties: { uid: number; party: Party }[];
  /** Policies currently held by this player (president or chancellor). */
  hand: Policy[] | null;
  /** Result of a peek power, only for the president. */
  peek: Policy[] | null;
}

export interface GameSnapshot {
  gid: string;
  phase: Phase;
  started: boolean;
  finished: boolean;
  maxPlayers: number;
  players: PublicPlayer[];
  presidentIndex: number;
  chancellorIndex: number | null;
  presidentElect: number | null;
  chancellorElect: number | null;
  electionTracker: number;
  enactedLiberal: number;
  enactedFascist: number;
  deckSize: number;
  discardSize: number;
  powers: (Power | null)[];
  vetoUnlocked: boolean;
  power: Power | null;
  startTime: number | null;
  winner: Winner | null;
  winMethod: string | null;
  votedUids: number[];
  revealedRoles: { uid: number; role: Role }[] | null;
  history: GameEvent[];
  you: PrivateState;
}

export interface LobbySnapshot {
  gid: string;
  started: false;
  maxPlayers: number;
  players: Pick<PublicPlayer, 'uid' | 'name' | 'index'>[];
  startTime: number | null;
  minPlayers: number;
}

export interface ChatMessage {
  uid: number;
  name: string;
  message: string;
  at: number;
}

export interface AuthResult {
  token: string;
  user: PublicUser;
}

export type RenameResult = { ok: true; user: PublicUser } | { ok: false; error: string };

export interface ClientToServerEvents {
  'lobby:join': () => void;
  'lobby:leave': () => void;
  'game:chancellor': (payload: { uid: number }, ack?: (error?: string) => void) => void;
  'game:vote': (payload: { up: boolean }, ack?: (error?: string) => void) => void;
  'game:policy': (
    payload: { index?: number; veto?: boolean },
    ack?: (error?: string) => void,
  ) => void;
  'game:power': (payload: { uid?: number }, ack?: (error?: string) => void) => void;
  'game:quit': (ack?: (error?: string) => void) => void;
  'profile:rename': (payload: { name: string }, ack?: (result: RenameResult) => void) => void;
  'chat:send': (payload: { message: string }) => void;
  'chat:typing': (payload: { on: boolean }) => void;
  'feedback:send': (payload: { type: string; body: string }, ack?: (ok: boolean) => void) => void;
}

export interface ServerToClientEvents {
  'auth:ok': (payload: { user: PublicUser }) => void;
  'lobby:state': (state: LobbySnapshot | null) => void;
  'game:state': (state: GameSnapshot) => void;
  'chat:message': (message: ChatMessage) => void;
  'chat:typing': (payload: { uid: number; on: boolean }) => void;
  notice: (payload: { message: string }) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  user?: PublicUser;
  roomId?: string;
}
