import { io } from 'socket.io-client';

const BASE = process.env.SMOKE_BASE ?? 'http://127.0.0.1:3000';
const PLAYERS = Number(process.env.SMOKE_PLAYERS ?? 5);
const clients = [];

const log = (...parts) => console.log(new Date().toISOString(), ...parts);

async function makeClient(index) {
  const response = await fetch(`${BASE}/api/auth/guest`, { method: 'POST' });
  if (!response.ok) {
    throw new Error(`guest login failed: ${response.status} ${await response.text()}`);
  }
  const { token, user } = await response.json();
  const socket = io(BASE, { auth: { token }, reconnection: false, transports: ['websocket'] });
  const client = { index, token, user, socket, acted: new Set() };
  clients.push(client);
  return client;
}

const waitFor = (socket, event, timeoutMs = 10000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

let snapshotCount = 0;
let finished = false;
let resolveFinished;
const finishedPromise = new Promise((resolve) => {
  resolveFinished = resolve;
});

function handleState(client, state) {
  snapshotCount += 1;
  if (state.phase === 'finished' && !finished) {
    finished = true;
    log(
      'FINISHED',
      JSON.stringify({
        winner: state.winner,
        method: state.winMethod,
        liberal: state.enactedLiberal,
        fascist: state.enactedFascist,
        players: state.players.length,
        history: state.history.length,
        snapshots: snapshotCount,
      }),
    );
    resolveFinished();
    return;
  }
  act(client, state);
}

function act(client, state) {
  const me = client.user.id;
  const presidentUid = state.players[state.presidentIndex]?.uid;
  const chancellorUid =
    state.chancellorIndex == null ? null : state.players[state.chancellorIndex]?.uid;
  const key = (suffix) => `${state.history.length}:${state.phase}:${suffix}`;

  if (state.phase === 'chancellor' && me === presidentUid) {
    const k = key('chancellor');
    if (client.acted.has(k)) return;
    client.acted.add(k);
    const candidates = state.players.filter(
      (player) =>
        player.alive &&
        player.uid !== presidentUid &&
        player.index !== state.chancellorElect &&
        !(state.players.length > 5 && player.index === state.presidentElect),
    );
    const target = candidates[0] ?? state.players.find((p) => p.alive && p.uid !== presidentUid);
    if (!target) return;
    log(`chancellor by ${me} -> ${target.uid}`);
    client.socket.emit('game:chancellor', { uid: target.uid }, (error) => {
      if (error) log('chancellor rejected:', error);
    });
    return;
  }

  if (state.phase === 'voting' && !state.votedUids.includes(me)) {
    const k = key(`vote:${me}`);
    if (client.acted.has(k)) return;
    client.acted.add(k);
    client.socket.emit('game:vote', { up: true }, (error) => {
      if (error) {
        client.acted.delete(k);
        log('vote rejected:', error);
      }
    });
    return;
  }

  if (state.phase === 'president-discard' && me === presidentUid) {
    const k = key('discard');
    if (client.acted.has(k)) return;
    client.acted.add(k);
    log(`president ${me} discards`);
    client.socket.emit('game:policy', { index: 0 }, (error) => {
      if (error) log('discard rejected:', error);
    });
    return;
  }

  if (state.phase === 'chancellor-enact' && me === chancellorUid) {
    const k = key('enact');
    if (client.acted.has(k)) return;
    client.acted.add(k);
    log(`chancellor ${me} enacts`);
    client.socket.emit('game:policy', { index: 0 }, (error) => {
      if (error) log('enact rejected:', error);
    });
    return;
  }

  if (state.phase === 'veto-request' && me === presidentUid) {
    const k = key('veto');
    if (client.acted.has(k)) return;
    client.acted.add(k);
    client.socket.emit('game:policy', { veto: false }, (error) => {
      if (error) log('veto rejected:', error);
    });
    return;
  }

  if (state.phase === 'power' && me === presidentUid) {
    const k = key(`power:${state.power}`);
    if (client.acted.has(k)) return;
    client.acted.add(k);
    if (state.power === 'peek') {
      log(`president ${me} uses peek`);
      client.socket.emit('game:power', {}, (error) => {
        if (error) log('peek rejected:', error);
      });
      return;
    }
    const target = state.players.find(
      (player) =>
        player.alive &&
        player.uid !== me &&
        !(state.power === 'investigate' && state.you.investigated.includes(player.uid)),
    );
    if (!target) return;
    log(`president ${me} uses ${state.power} on ${target.uid}`);
    client.socket.emit('game:power', { uid: target.uid }, (error) => {
      if (error) log('power rejected:', error);
    });
  }
}

const timeout = (ms) =>
  new Promise((_, reject) => setTimeout(() => reject(new Error('smoke timeout')), ms));

try {
  for (let i = 0; i < PLAYERS; i += 1) {
    const client = await makeClient(i);
    const connected = waitFor(client.socket, 'connect');
    client.socket.on('game:state', (state) => handleState(client, state));
    client.socket.on('notice', (payload) => log(`notice(${client.user.name}):`, payload.message));
    client.socket.on('connect_error', (error) =>
      log(`connect_error(${client.user.name}):`, error.message),
    );
    await connected;
    client.socket.emit('lobby:join');
    log(`joined ${client.user.name} (uid ${client.user.id})`);
  }

  const chatReceived = waitFor(clients[1].socket, 'chat:message', 3000);
  clients[0].socket.emit('chat:send', { message: 'smoke test chat' });
  const chat = await chatReceived;
  if (chat.message !== 'smoke test chat') {
    throw new Error(`unexpected chat payload: ${JSON.stringify(chat)}`);
  }
  log('chat OK');

  await Promise.race([finishedPromise, timeout(60000)]);
  log('smoke test completed successfully');
  for (const client of clients) client.socket.disconnect();
  process.exit(0);
} catch (error) {
  log('smoke test FAILED:', error.message);
  for (const client of clients) client.socket.disconnect();
  process.exit(1);
}
