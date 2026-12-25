import type { AuthResult } from '@shared/protocol';
import { showView, toast } from './dom';
import { clearSession, getToken, saveSession } from './session';
import { connectSocket, disconnectSocket } from './socket';
import { createGame } from './ui/game';
import { createLobby } from './ui/lobby';
import { initProfile, setDisplayedName } from './ui/profile';
import { initWelcome } from './ui/welcome';

const lobbyView = createLobby();
const gameView = createGame();

const wireSocket = (token: string): void => {
  const socket = connectSocket(token);

  socket.on('connect', () => {
    socket.emit('lobby:join');
  });

  socket.on('connect_error', (error: Error) => {
    if (/unauthorized/i.test(error.message)) {
      clearSession();
      disconnectSocket();
      lobbyView.reset();
      gameView.reset();
      showView('welcome');
      toast('Your session expired. Please sign in again.');
    } else {
      toast('Connection error, retrying...');
    }
  });

  socket.on('lobby:state', (state) => {
    if (!state) {
      return;
    }
    showView('lobby');
    lobbyView.render(state);
  });

  socket.on('game:state', (state) => {
    showView('game');
    gameView.render(state);
  });

  socket.on('auth:ok', (payload) => {
    const token = getToken();
    if (token) {
      saveSession(token, payload.user);
    }
    setDisplayedName(payload.user.name);
  });

  socket.on('chat:message', (message) => gameView.receiveChat(message));
  socket.on('chat:typing', (payload) => gameView.receiveTyping(payload));
  socket.on('notice', (payload) => toast(payload.message));
};

const startSession = (result: AuthResult): void => {
  saveSession(result.token, result.user);
  setDisplayedName(result.user.name);
  showView('lobby');
  wireSocket(result.token);
};

initProfile();
initWelcome(startSession);

const existingToken = getToken();
if (existingToken) {
  showView('lobby');
  wireSocket(existingToken);
} else {
  showView('welcome');
}
