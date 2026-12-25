import { AuthError, authenticateToken, renameUser } from '../auth/service.js';
import { query } from '../db/index.js';
import { logger } from '../logger.js';
import type { RoomManager } from '../rooms/manager.js';
import type { GameServer, GameSocket } from '../rooms/room.js';

const MAX_FEEDBACK_LENGTH = 2000;
const FEEDBACK_TYPES = new Set(['Feedback', 'Bug', 'Other']);

const currentRoom = (rooms: RoomManager, socket: GameSocket) => rooms.getRoom(socket.data.roomId);

export const registerSockets = (io: GameServer, rooms: RoomManager): void => {
  io.use(async (socket, next) => {
    try {
      const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
      if (typeof token !== 'string' || token.length === 0) {
        next(new Error('unauthorized'));
        return;
      }
      const user = await authenticateToken(token);
      if (!user) {
        next(new Error('unauthorized'));
        return;
      }
      socket.data.user = user;
      next();
    } catch (error) {
      logger.error('Socket authentication failed', error);
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }
    socket.emit('auth:ok', { user });

    socket.on('lobby:join', () => {
      const room = rooms.join(user, socket);
      logger.debug(`User ${user.name} joined room ${room.gid}`);
    });

    socket.on('lobby:leave', () => {
      rooms.leave(socket);
    });

    socket.on('game:chancellor', (payload, ack) => {
      const room = currentRoom(rooms, socket);
      if (!room) {
        ack?.('Not in a game');
        return;
      }
      ack?.(room.chooseChancellor(socket, payload.uid));
    });

    socket.on('game:vote', (payload, ack) => {
      const room = currentRoom(rooms, socket);
      if (!room) {
        ack?.('Not in a game');
        return;
      }
      ack?.(room.vote(socket, payload.up));
    });

    socket.on('game:policy', (payload, ack) => {
      const room = currentRoom(rooms, socket);
      if (!room) {
        ack?.('Not in a game');
        return;
      }
      ack?.(room.policy(socket, payload));
    });

    socket.on('game:power', (payload, ack) => {
      const room = currentRoom(rooms, socket);
      if (!room) {
        ack?.('Not in a game');
        return;
      }
      ack?.(room.power(socket, payload.uid));
    });

    socket.on('game:quit', (ack) => {
      const room = currentRoom(rooms, socket);
      if (!room) {
        ack?.('Not in a game');
        return;
      }
      const error = room.quit(socket);
      room.leaveLobby(socket);
      ack?.(error);
    });

    socket.on('chat:send', (payload) => {
      const room = currentRoom(rooms, socket);
      if (room && typeof payload?.message === 'string') {
        room.chat(socket, payload.message);
      }
    });

    socket.on('chat:typing', (payload) => {
      const room = currentRoom(rooms, socket);
      if (room) {
        room.typing(socket, Boolean(payload?.on));
      }
    });

    socket.on('profile:rename', async (payload, ack) => {
      try {
        const updated = await renameUser(user.id, payload?.name);
        for (const peer of io.sockets.sockets.values()) {
          const peerUser = peer.data.user;
          if (peerUser?.id === updated.id) {
            peerUser.name = updated.name;
            peer.emit('auth:ok', { user: { ...peerUser } });
          }
        }
        rooms.renamePlayer(updated.id, updated.name);
        ack?.({ ok: true, user: updated });
      } catch (error) {
        if (error instanceof AuthError) {
          ack?.({ ok: false, error: error.message });
          return;
        }
        logger.error('Could not rename player', error);
        ack?.({ ok: false, error: 'Unexpected server error' });
      }
    });

    socket.on('feedback:send', async (payload, ack) => {
      const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
      const type = typeof payload?.type === 'string' ? payload.type : '';
      if (!FEEDBACK_TYPES.has(type) || body.length < 6 || body.length > MAX_FEEDBACK_LENGTH) {
        ack?.(false);
        return;
      }
      try {
        await query(
          `INSERT INTO feedback (user_id, username, report_type, feedback) VALUES (?, ?, ?, ?)`,
          [user.id, user.name, type, body],
        );
        ack?.(true);
      } catch (error) {
        logger.error('Could not store feedback', error);
        ack?.(false);
      }
    });

    socket.on('disconnect', () => {
      const room = currentRoom(rooms, socket);
      room?.handleDisconnect(socket);
    });
  });
};
