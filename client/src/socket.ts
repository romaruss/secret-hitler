import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/protocol';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let current: AppSocket | null = null;

export const connectSocket = (token: string): AppSocket => {
  if (current) {
    current.removeAllListeners();
    current.disconnect();
  }
  current = io({
    auth: { token },
    transports: ['websocket', 'polling'],
  });
  return current;
};

export const getSocket = (): AppSocket | null => current;

export const disconnectSocket = (): void => {
  if (current) {
    current.removeAllListeners();
    current.disconnect();
    current = null;
  }
};
