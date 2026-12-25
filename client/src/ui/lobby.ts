import type { LobbySnapshot } from '@shared/protocol';
import { byId, clear, el, setVisible } from '../dom';
import { openProfileDialog } from './profile';

const updateCountdown = (
  state: LobbySnapshot,
  countdown: HTMLElement,
  summary: HTMLElement,
): void => {
  const playerCount = state.players.length;
  summary.textContent = `${playerCount} of ${state.maxPlayers}`;

  if (state.startTime && playerCount >= state.minPlayers) {
    const remaining = Math.max(0, Math.ceil((state.startTime - Date.now()) / 1000));
    countdown.textContent = remaining > 0 ? `starting in ${remaining} seconds...` : 'starting...';
  } else {
    const needed = Math.max(0, state.minPlayers - playerCount);
    countdown.textContent =
      needed > 0
        ? `${needed} more player${needed === 1 ? '' : 's'} needed...`
        : 'waiting for players...';
  }
};

export const createLobby = (): { render: (state: LobbySnapshot) => void; reset: () => void } => {
  let interval: ReturnType<typeof setInterval> | undefined;
  let latest: LobbySnapshot | null = null;

  const stop = (): void => {
    if (interval) {
      clearInterval(interval);
      interval = undefined;
    }
  };

  const render = (state: LobbySnapshot): void => {
    latest = state;
    const summary = byId('lobby-player-summary');
    const countdown = byId('lobby-countdown');
    const list = byId('lobby-players');
    if (!summary || !countdown || !list) {
      return;
    }

    clear(list);
    state.players.forEach((player, index) => {
      const slot = el('div', { className: 'lobby-player' });
      slot.append(
        el('span', { className: 'lobby-avatar', text: String(index + 1).padStart(2, '0') }),
        el('span', { className: 'lobby-name', text: player.name }),
        el('span', { className: 'lobby-ready', text: 'Seated' }),
      );
      list.append(slot);
    });

    updateCountdown(state, countdown, summary);
    stop();
    if (state.startTime) {
      interval = setInterval(() => {
        if (latest) {
          updateCountdown(latest, countdown, summary);
        }
      }, 1000);
    }
  };

  const reset = (): void => {
    stop();
    latest = null;
    const list = byId('lobby-players');
    if (list) {
      clear(list);
    }
    setVisible(byId('lobby-countdown'), true);
  };

  byId('lobby-rename')?.addEventListener('click', openProfileDialog);

  window.addEventListener('beforeunload', (event) => {
    if (latest && latest.players.length > 0) {
      event.preventDefault();
      event.returnValue =
        'You will not be removed immediately from the game. Use the menu to quit if you want to leave permanently.';
    }
  });

  return { render, reset };
};
