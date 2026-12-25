import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  GameSnapshot,
  InterServerEvents,
  PublicUser,
  ServerToClientEvents,
  SocketData,
} from '../../../shared/protocol.js';
import { incrementStat } from '../auth/service.js';
import { nowIso, query } from '../db/index.js';
import type { GameEngine } from '../game/engine.js';
import { GameError } from '../game/engine.js';
import { logger } from '../logger.js';

export type GameServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
export type GameSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export interface RoomOptions {
  startDelaySeconds: number;
  onEmpty: (gid: string) => void;
}

const MAX_CHAT_LENGTH = 500;

export class GameRoom {
  private readonly sockets = new Map<number, Set<GameSocket>>();
  private autoStartTimer: ReturnType<typeof setTimeout> | undefined;
  private persistedFinish = false;
  private destroyed = false;

  constructor(
    private readonly io: GameServer,
    readonly engine: GameEngine,
    private readonly options: RoomOptions,
  ) {}

  get gid(): string {
    return this.engine.gid;
  }

  addSocket(user: PublicUser, socket: GameSocket): void {
    this.engine.addPlayer(user.id, user.name);
    this.engine.setConnected(user.id, true);

    let userSockets = this.sockets.get(user.id);
    if (!userSockets) {
      userSockets = new Set();
      this.sockets.set(user.id, userSockets);
    }
    userSockets.add(socket);

    socket.data.roomId = this.gid;
    void socket.join(this.gid);

    if (this.engine.started) {
      this.broadcast();
    } else {
      this.scheduleAutoStart();
      this.broadcastLobby();
    }
  }

  hasPlayer(uid: number): boolean {
    return this.engine.getPlayerByUid(uid) != null;
  }

  renamePlayer(uid: number, name: string): void {
    if (!this.engine.renamePlayer(uid, name)) {
      return;
    }
    this.broadcast();
  }

  handleDisconnect(socket: GameSocket): void {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return;
    }
    this.detachSocket(uid, socket);

    if (!this.engine.started) {
      // Players who drop from the lobby are removed right away (like the original).
      if (this.sockets.get(uid)?.size) {
        return;
      }
      this.engine.leaveLobby(uid);
      this.cancelAutoStartIfNeeded();
      this.broadcastLobby();
    } else {
      this.engine.setConnected(uid, false);
      this.broadcast();
    }
    this.removeIfEmpty();
  }

  leaveLobby(socket: GameSocket): boolean {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return false;
    }
    this.detachSocket(uid, socket);
    socket.data.roomId = undefined;
    void socket.leave(this.gid);
    if (!this.engine.started) {
      this.engine.leaveLobby(uid);
      this.cancelAutoStartIfNeeded();
      this.broadcastLobby();
      this.removeIfEmpty();
    }
    return true;
  }

  private detachSocket(uid: number, socket: GameSocket): void {
    const userSockets = this.sockets.get(uid);
    if (!userSockets) {
      return;
    }
    userSockets.delete(socket);
    if (userSockets.size === 0) {
      this.sockets.delete(uid);
    }
  }

  private removeIfEmpty(): void {
    if (this.destroyed) {
      return;
    }
    if (this.engine.players.length === 0) {
      this.destroy();
      this.options.onEmpty(this.gid);
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.autoStartTimer) {
      clearTimeout(this.autoStartTimer);
      this.autoStartTimer = undefined;
    }
  }

  // ---------------------------------------------------------------------------
  // Game actions
  // ---------------------------------------------------------------------------

  runAction(socket: GameSocket, action: () => void): string | undefined {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return 'Not authenticated';
    }
    try {
      action();
      this.afterAction();
      return undefined;
    } catch (error) {
      if (error instanceof GameError) {
        return error.message;
      }
      logger.error('Unhandled game action error', error);
      return 'Unexpected server error';
    }
  }

  chooseChancellor(socket: GameSocket, targetUid: number): string | undefined {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return 'Not authenticated';
    }
    return this.runAction(socket, () => this.engine.chooseChancellor(uid, targetUid));
  }

  vote(socket: GameSocket, up: boolean): string | undefined {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return 'Not authenticated';
    }
    return this.runAction(socket, () => this.engine.vote(uid, up));
  }

  policy(socket: GameSocket, payload: { index?: number; veto?: boolean }): string | undefined {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return 'Not authenticated';
    }
    return this.runAction(socket, () => {
      if (payload.veto != null) {
        if (this.engine.phase === 'veto-request') {
          this.engine.resolveVeto(uid, payload.veto);
        } else {
          this.engine.requestVeto(uid);
        }
        return;
      }
      if (payload.index == null) {
        throw new GameError('A policy index is required');
      }
      if (this.engine.phase === 'president-discard') {
        this.engine.discardPolicy(uid, payload.index);
      } else if (this.engine.phase === 'chancellor-enact') {
        this.engine.enactPolicy(uid, payload.index);
      } else if (this.engine.phase === 'power' && this.engine.power === 'peek') {
        this.engine.usePower(uid);
      } else {
        throw new GameError('No policy action available right now');
      }
    });
  }

  power(socket: GameSocket, targetUid?: number): string | undefined {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return 'Not authenticated';
    }
    return this.runAction(socket, () => this.engine.usePower(uid, targetUid));
  }

  quit(socket: GameSocket): string | undefined {
    const uid = socket.data.user?.id;
    if (uid == null) {
      return 'Not authenticated';
    }
    const result = this.runAction(socket, () => {
      if (!this.engine.quit(uid)) {
        return;
      }
      incrementStat([uid], 'quit').catch((error) => logger.error('Stat update failed', error));
    });
    return result;
  }

  chat(socket: GameSocket, message: string): void {
    const user = socket.data.user;
    if (!user) {
      return;
    }
    const trimmed = message.trim().slice(0, MAX_CHAT_LENGTH);
    if (!trimmed) {
      return;
    }
    if (this.engine.started) {
      try {
        const event = this.engine.recordChat(user.id, trimmed);
        this.io.to(this.gid).emit('chat:message', {
          uid: event.uid,
          name: event.name,
          message: event.message,
          at: event.at,
        });
        return;
      } catch {
        return;
      }
    }
    this.io.to(this.gid).emit('chat:message', {
      uid: user.id,
      name: user.name,
      message: trimmed,
      at: Date.now(),
    });
  }

  typing(socket: GameSocket, on: boolean): void {
    const user = socket.data.user;
    if (!user) {
      return;
    }
    socket.to(this.gid).emit('chat:typing', { uid: user.id, on });
  }

  private afterAction(): void {
    if (this.engine.finished) {
      if (!this.persistedFinish) {
        this.persistedFinish = true;
        void this.persistFinish();
      }
    }
    this.broadcast();
    if (!this.engine.started) {
      this.scheduleAutoStart();
    }
  }

  // ---------------------------------------------------------------------------
  // Broadcasting
  // ---------------------------------------------------------------------------

  broadcast(): void {
    if (!this.engine.started) {
      this.broadcastLobby();
      return;
    }
    for (const [uid, userSockets] of this.sockets) {
      const snapshot: GameSnapshot = this.engine.snapshotFor(uid);
      for (const socket of userSockets) {
        socket.emit('game:state', snapshot);
      }
    }
  }

  private broadcastLobby(): void {
    const snapshot = this.engine.lobbySnapshot();
    for (const userSockets of this.sockets.values()) {
      for (const socket of userSockets) {
        socket.emit('lobby:state', snapshot);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Autostart
  // ---------------------------------------------------------------------------

  private scheduleAutoStart(): void {
    if (this.engine.started || this.engine.finished) {
      return;
    }
    if (!this.engine.canStart()) {
      this.cancelAutoStartIfNeeded();
      return;
    }
    if (this.engine.isFull()) {
      this.startGame();
      return;
    }
    if (this.autoStartTimer) {
      return;
    }
    const delay = this.options.startDelaySeconds;
    this.engine.autoStartAt = Date.now() + delay * 1000;
    this.autoStartTimer = setTimeout(() => {
      this.autoStartTimer = undefined;
      this.startGame();
    }, delay * 1000);
    this.broadcastLobby();
  }

  private cancelAutoStartIfNeeded(): void {
    if (this.engine.canStart()) {
      return;
    }
    if (this.autoStartTimer) {
      clearTimeout(this.autoStartTimer);
      this.autoStartTimer = undefined;
    }
    this.engine.autoStartAt = null;
  }

  private startGame(): void {
    if (this.engine.started) {
      return;
    }
    if (!this.engine.canStart()) {
      return;
    }
    if (this.autoStartTimer) {
      clearTimeout(this.autoStartTimer);
      this.autoStartTimer = undefined;
    }
    try {
      this.engine.start();
    } catch (error) {
      logger.error('Could not start game', error);
      return;
    }
    const ids = this.engine.players.map((player) => player.uid);
    incrementStat(ids, 'started').catch((error) => logger.error('Stat update failed', error));
    void this.persistStart();
    this.broadcast();
  }

  // ---------------------------------------------------------------------------
  // Persistence (best effort: the game keeps working if the DB is unavailable)
  // ---------------------------------------------------------------------------

  private async persistStart(): Promise<void> {
    const playerIds = this.engine.players.map((player) => player.uid).join(',');
    const playerNames = this.engine.players.map((player) => player.name).join(',');
    const now = nowIso();
    try {
      await query(
        `INSERT INTO games (id, state, started_at, player_count, player_ids, player_names, start_index, version, updated_at)
         VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           state = excluded.state,
           started_at = excluded.started_at,
           player_count = excluded.player_count,
           player_ids = excluded.player_ids,
           player_names = excluded.player_names,
           start_index = excluded.start_index,
           version = excluded.version,
           updated_at = excluded.updated_at`,
        [
          this.gid,
          now,
          this.engine.players.length,
          playerIds,
          playerNames,
          this.engine.presidentIndex,
          '2.0.0',
          now,
        ],
      );
    } catch (error) {
      logger.error('Could not persist game start', error);
    }
  }

  private async persistFinish(): Promise<void> {
    const snapshot = this.engine.snapshotFor(-1);
    const now = nowIso();
    try {
      await query(
        `UPDATE games SET
           state = 2,
           finished_at = ?,
           enacted_liberal = ?,
           enacted_fascist = ?,
           liberal_victory = ?,
           win_method = ?,
           history = ?,
           updated_at = ?
         WHERE id = ?`,
        [
          now,
          this.engine.enactedLiberal,
          this.engine.enactedFascist,
          this.engine.winner === 'liberal' ? true : this.engine.winner === 'fascist' ? false : null,
          this.engine.winMethod,
          JSON.stringify(snapshot.history),
          now,
          this.gid,
        ],
      );
    } catch (error) {
      logger.error('Could not persist game result', error);
    }

    const activeIds = this.engine.players
      .filter((player) => !player.quit)
      .map((player) => player.uid);
    if (activeIds.length > 0) {
      incrementStat(activeIds, 'finished').catch((error) =>
        logger.error('Stat update failed', error),
      );
    }
  }
}
