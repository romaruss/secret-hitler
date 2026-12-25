import { randomUUID } from 'node:crypto';
import type { PublicUser } from '../../../shared/protocol.js';
import { GameEngine } from '../game/engine.js';
import { logger } from '../logger.js';
import { GameRoom, type GameServer, type GameSocket } from './room.js';

export interface RoomManagerOptions {
  minPlayers: number;
  maxPlayers: number;
  startDelaySeconds: number;
}

export class RoomManager {
  private readonly rooms = new Map<string, GameRoom>();

  constructor(
    private readonly io: GameServer,
    private readonly options: RoomManagerOptions,
  ) {}

  get roomCount(): number {
    return this.rooms.size;
  }

  getRoom(gid: string | undefined): GameRoom | undefined {
    return gid ? this.rooms.get(gid) : undefined;
  }

  createRoom(): GameRoom {
    const gid = randomUUID();
    const engine = new GameEngine({
      gid,
      maxPlayers: this.options.maxPlayers,
      minPlayers: this.options.minPlayers,
    });
    const room = new GameRoom(this.io, engine, {
      startDelaySeconds: this.options.startDelaySeconds,
      onEmpty: (emptyGid) => this.removeRoom(emptyGid),
    });
    this.rooms.set(gid, room);
    logger.info(`Created game room ${gid}`);
    return room;
  }

  removeRoom(gid: string): void {
    const room = this.rooms.get(gid);
    if (room) {
      room.destroy();
      this.rooms.delete(gid);
      logger.info(`Removed game room ${gid}`);
    }
  }

  findByPlayer(uid: number): GameRoom | undefined {
    for (const room of this.rooms.values()) {
      if (room.engine.finished) {
        continue;
      }
      const player = room.engine.getPlayerByUid(uid);
      if (player && !player.quit) {
        return room;
      }
    }
    return undefined;
  }

  private findBestOpenRoom(): GameRoom | undefined {
    let best: GameRoom | undefined;
    for (const room of this.rooms.values()) {
      if (!room.engine.isOpen()) {
        continue;
      }
      if (!best || room.engine.players.length > best.engine.players.length) {
        best = room;
      }
    }
    return best;
  }

  join(user: PublicUser, socket: GameSocket): GameRoom {
    const existing = this.findByPlayer(user.id);
    const room = existing ?? this.findBestOpenRoom() ?? this.createRoom();
    room.addSocket(user, socket);
    return room;
  }

  renamePlayer(uid: number, name: string): void {
    for (const room of this.rooms.values()) {
      room.renamePlayer(uid, name);
    }
  }

  leave(socket: GameSocket): void {
    const gid = socket.data.roomId;
    if (!gid) {
      return;
    }
    const room = this.rooms.get(gid);
    if (!room) {
      return;
    }
    room.leaveLobby(socket);
  }
}
