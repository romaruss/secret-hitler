import type {
  ChatMessage,
  GameEvent,
  GameSnapshot,
  Policy,
  Power,
  PublicPlayer,
  Role,
} from '@shared/protocol';
import { byId, clear, $, el, must, setVisible, toast } from '../dom';
import { getUser } from '../session';
import { getSocket } from '../socket';
import { openProfileDialog } from './profile';

const roleClass = (role: Role): string => {
  if (role === 'hitler') {
    return 'fascist hitler';
  }
  return role;
};

const roleLabel = (role: Role): string =>
  role === 'liberal' ? 'Liberal' : role === 'fascist' ? 'Fascist' : 'Hitler';

const powerDescription = (power: Power | null): string => {
  switch (power) {
    case 'peek':
      return 'President checks the top 3 policy cards';
    case 'investigate':
      return "President investigates a player's identity card";
    case 'election':
      return 'President chooses the next presidential candidate';
    case 'bullet':
      return 'President kills a player';
    default:
      return '';
  }
};

export interface GameView {
  render: (state: GameSnapshot) => void;
  receiveChat: (message: ChatMessage) => void;
  receiveTyping: (payload: { uid: number; on: boolean }) => void;
  notice: (message: string) => void;
  reset: () => void;
}

export const createGame = (): GameView => {
  let state: GameSnapshot | null = null;
  let myUid = -1;
  let processedGid: string | null = null;
  let processedHistoryLength = 0;
  let shownStartGid: string | null = null;
  let shownVictoryGid: string | null = null;

  const renderedChats = new Set<string>();
  const typingTimers = new Map<number, ReturnType<typeof setTimeout>>();

  const me = (): PublicPlayer | undefined => state?.players.find((player) => player.uid === myUid);

  const playerByUid = (uid: number): PublicPlayer | undefined =>
    state?.players.find((player) => player.uid === uid);

  const onAck = (error?: string): void => {
    if (error) {
      toast(error);
    }
  };

  // ---------------------------------------------------------------------------
  // Overlay
  // ---------------------------------------------------------------------------

  const hideOverlay = (): void => {
    must('overlay').style.display = 'none';
    must('game-mat').classList.remove('overlay');
  };

  const showOverlaySection = (name: string): void => {
    for (const section of Array.from(document.querySelectorAll('#overlay .toggle-section'))) {
      (section as HTMLElement).style.display = 'none';
    }
    setVisible(byId(`overlay-${name}`), true);
    must('overlay').style.display = '';
    must('game-mat').classList.add('overlay');
  };

  const showInfo = (nodes: Node[]): void => {
    const detail = $('#overlay-info .detail');
    const extras = $('#overlay-info .extras');
    if (!detail || !extras) {
      return;
    }
    clear(detail);
    clear(extras);
    for (const node of nodes) {
      detail.append(node);
    }
    showOverlaySection('info');
  };

  const continueButton = (): HTMLElement =>
    el('button', {
      className: 'large',
      text: 'continue',
      attrs: { id: 'overlay-continue' },
    });

  const objectiveText = (snapshot: GameSnapshot): string => {
    if (snapshot.you.role === 'liberal') {
      return 'Work with the other Liberals to pass 5 Liberal policies, or assassinate Hitler with a Fascist bullet policy.';
    }
    if (snapshot.you.role === 'fascist') {
      return 'Work with the other Fascists to enact 6 Fascist policies, or elect Hitler as Chancellor after the third Fascist policy.';
    }
    return 'Keep a low profile: help enact 6 Fascist policies, or get yourself elected Chancellor after the third Fascist policy.';
  };

  const showStartOverlay = (snapshot: GameSnapshot): void => {
    const nodes: Node[] = [
      el('h2', { children: [el('em', { text: 'welcome to...' })] }),
      el('h1', { text: 'Secret Hitler' }),
      el('h3', {
        children: [
          document.createTextNode('Your secret role this game is: '),
          el('strong', { text: roleLabel(snapshot.you.role) }),
        ],
      }),
      el('div', { className: `avatar image ${roleClass(snapshot.you.role)}` }),
      el('p', { text: objectiveText(snapshot) }),
    ];

    if (snapshot.you.teammates.length > 0) {
      const names = snapshot.you.teammates
        .map((uid) => playerByUid(uid)?.name ?? `player ${uid}`)
        .join(', ');
      nodes.push(el('p', { text: `Your fellow fascists: ${names}` }));
      if (snapshot.you.hitlerUid != null) {
        const hitler = playerByUid(snapshot.you.hitlerUid);
        if (hitler) {
          nodes.push(el('p', { text: `Hitler is ${hitler.name}.` }));
        }
      }
    } else if (snapshot.you.role !== 'liberal') {
      nodes.push(el('p', { text: 'You do not know the other fascists this game.' }));
    }

    nodes.push(continueButton());
    showInfo(nodes);
  };

  const victoryText = (snapshot: GameSnapshot): string => {
    if (snapshot.winner == null) {
      return 'The game was abandoned.';
    }
    const liberals = snapshot.winner === 'liberal';
    const name = liberals ? 'Liberal' : 'Fascist';
    switch (snapshot.winMethod) {
      case 'policy':
        return `${name}s enacted their final policy.`;
      case 'hitler':
        return liberals
          ? 'The Liberals successfully found and killed Hitler.'
          : 'The Fascists elected Hitler as Chancellor.';
      case 'hitler quit':
        return 'The Liberals successfully scared Hitler out of the Thumb Bunker.';
      case 'remaining':
        return 'Too many players left the game to continue.';
      default:
        return `${name}s win!`;
    }
  };

  const showVictoryOverlay = (snapshot: GameSnapshot): void => {
    const title =
      snapshot.winner == null
        ? 'Game Over'
        : `${snapshot.winner === 'liberal' ? 'Liberal' : 'Fascist'}s win!`;
    const nodes: Node[] = [el('h1', { text: title }), el('h3', { text: victoryText(snapshot) })];
    if (snapshot.revealedRoles) {
      const list = el('p');
      const parts = snapshot.revealedRoles.map((entry) => {
        const player = playerByUid(entry.uid);
        return `${player?.name ?? entry.uid}: ${roleLabel(entry.role)}`;
      });
      list.textContent = parts.join(' · ');
      nodes.push(list);
    }
    nodes.push(continueButton());
    nodes.push(
      el('p', {
        children: [
          el('button', {
            className: 'menu-feedback large',
            text: 'give feedback',
          }),
        ],
      }),
    );
    showInfo(nodes);
  };

  // ---------------------------------------------------------------------------
  // Chat
  // ---------------------------------------------------------------------------

  const appendChat = (event: GameEvent & { type: 'chat' }): void => {
    const key = `${event.at}|${event.uid}|${event.message}`;
    if (renderedChats.has(key)) {
      return;
    }
    renderedChats.add(key);
    const overlayChat = byId('overlay-chat');
    if (overlayChat) {
      const paragraph = el('p');
      paragraph.append(
        el('strong', { text: `${event.name}: ` }),
        document.createTextNode(event.message),
      );
      overlayChat.append(paragraph);
      overlayChat.scrollTop = overlayChat.scrollHeight;
    }
    const slot = byId(`ps${event.uid}`);
    const chat = slot?.querySelector('.chat');
    if (chat) {
      chat.textContent = event.message;
    }
  };

  const processHistory = (snapshot: GameSnapshot): void => {
    if (processedGid !== snapshot.gid) {
      processedGid = snapshot.gid;
      processedHistoryLength = 0;
      renderedChats.clear();
      const overlayChat = byId('overlay-chat');
      if (overlayChat) {
        clear(overlayChat);
      }
    }
    for (let i = processedHistoryLength; i < snapshot.history.length; i += 1) {
      const event = snapshot.history[i];
      if (event?.type === 'chat') {
        appendChat(event);
      }
    }
    processedHistoryLength = snapshot.history.length;
  };

  // ---------------------------------------------------------------------------
  // Board + cards
  // ---------------------------------------------------------------------------

  const renderBoard = (snapshot: GameSnapshot): void => {
    const fascist = must('board-fascist');
    clear(fascist);
    for (let i = 0; i < 6; i += 1) {
      const placeholder = el('div', { className: 'policy-placeholder card fascist' });
      if (i >= 3) {
        placeholder.classList.add('danger');
      }
      if (i === 5) {
        placeholder.classList.add('victory');
      }
      if (i < snapshot.enactedFascist) {
        placeholder.append(el('div', { className: 'policy image fascist' }));
      } else {
        const power = snapshot.powers[i] ?? null;
        if (power) {
          placeholder.append(el('div', { className: 'detail', text: powerDescription(power) }));
        }
      }
      fascist.append(placeholder);
    }

    const liberal = must('board-liberal');
    clear(liberal);
    for (let i = 0; i < 5; i += 1) {
      const placeholder = el('div', { className: 'policy-placeholder card liberal' });
      if (i >= 3) {
        placeholder.classList.add('danger');
      }
      if (i === 4) {
        placeholder.classList.add('victory');
      }
      if (i < snapshot.enactedLiberal) {
        placeholder.append(el('div', { className: 'policy image liberal' }));
      }
      liberal.append(placeholder);
    }

    const draw = must('pile-draw').querySelector('.pile-cards');
    if (draw) {
      draw.textContent = String(snapshot.deckSize);
    }
    const discard = must('pile-discard').querySelector('.pile-cards');
    if (discard) {
      discard.textContent = String(snapshot.discardSize);
    }

    document.querySelectorAll('.tracker-slot').forEach((slot, index) => {
      slot.classList.toggle('selected', index < snapshot.electionTracker);
    });
  };

  const buildPolicyCards = (
    policies: Policy[],
    options: { veto?: boolean; interactive?: boolean },
  ): void => {
    const container = must('cards-policy');
    clear(container);
    policies.forEach((policy, index) => {
      const card = el('div', { className: `card policy image ${policy}` });
      if (options.interactive !== false) {
        card.setAttribute('data-index', String(index));
        card.style.cursor = 'pointer';
      }
      container.append(card);
    });
    if (options.veto) {
      const veto = el('div', {
        className: 'card policy veto',
        attrs: { id: 'veto-request', 'data-veto': 'true' },
      });
      veto.style.cursor = 'pointer';
      veto.append(el('span', { text: 'Request Veto' }));
      container.append(veto);
    }
  };

  const showOptions = (buttons: { label: string; action: string }[]): void => {
    const container = must('cards-options');
    clear(container);
    for (const button of buttons) {
      container.append(
        el('button', {
          className: 'large',
          text: button.label,
          attrs: { 'data-action': button.action },
        }),
      );
    }
  };

  const renderCards = (snapshot: GameSnapshot): void => {
    const player = me();
    const isPresident = player != null && player.index === snapshot.presidentIndex;
    const isChancellor = player != null && player.index === snapshot.chancellorIndex;
    const groups = [
      'cards-position',
      'cards-role',
      'cards-vote',
      'cards-veto',
      'cards-policy',
      'cards-options',
    ];

    const roleCard = must('card-role');
    roleCard.classList.remove('liberal', 'fascist', 'hitler');
    roleCard.classList.add(...roleClass(snapshot.you.role).split(' '));
    roleCard.querySelector('.label')!.textContent = roleLabel(snapshot.you.role);
    const partyCard = must('card-party');
    partyCard.classList.remove('liberal', 'fascist');
    partyCard.classList.add(snapshot.you.party);
    partyCard.querySelector('.label')!.textContent =
      snapshot.you.party === 'liberal' ? 'Liberal' : 'Fascist';

    clear(must('cards-options'));
    const visible = new Set<string>();

    if (snapshot.phase === 'voting' && player?.alive && !snapshot.votedUids.includes(myUid)) {
      visible.add('cards-vote');
    } else if (snapshot.phase === 'president-discard' && isPresident && snapshot.you.hand) {
      buildPolicyCards(snapshot.you.hand, {});
      visible.add('cards-policy');
    } else if (snapshot.phase === 'chancellor-enact' && isChancellor && snapshot.you.hand) {
      buildPolicyCards(snapshot.you.hand, { veto: snapshot.vetoUnlocked });
      visible.add('cards-policy');
    } else if (snapshot.phase === 'veto-request' && isPresident) {
      visible.add('cards-veto');
    } else if (snapshot.phase === 'power' && snapshot.power === 'peek' && isPresident) {
      if (snapshot.you.peek) {
        buildPolicyCards(snapshot.you.peek, { interactive: false });
        visible.add('cards-policy');
        showOptions([{ label: 'Continue', action: 'peek-continue' }]);
        visible.add('cards-options');
      } else {
        showOptions([{ label: 'Peek at the top 3 policies', action: 'peek-start' }]);
        visible.add('cards-options');
      }
    } else {
      visible.add('cards-role');
    }

    for (const group of groups) {
      setVisible(byId(group), visible.has(group));
    }
  };

  // ---------------------------------------------------------------------------
  // Players
  // ---------------------------------------------------------------------------

  const lastVote = (snapshot: GameSnapshot): Map<number, boolean> => {
    const map = new Map<number, boolean>();
    for (let i = snapshot.history.length - 1; i >= 0; i -= 1) {
      const event = snapshot.history[i];
      if (event?.type === 'vote') {
        for (const vote of event.votes) {
          map.set(vote.uid, vote.up);
        }
        return map;
      }
      if (event?.type === 'chancellor-chosen') {
        return map;
      }
    }
    return map;
  };

  const canSelect = (target: PublicPlayer): boolean => {
    if (!state || state.finished) {
      return false;
    }
    const player = me();
    if (!player || !player.alive) {
      return false;
    }
    const isPresident = player.index === state.presidentIndex;
    if (!isPresident || !target.alive || target.uid === player.uid) {
      return false;
    }
    if (state.phase === 'chancellor') {
      if (state.chancellorElect != null && target.index === state.chancellorElect) {
        return false;
      }
      if (
        state.players.length > 5 &&
        state.presidentElect != null &&
        target.index === state.presidentElect
      ) {
        return false;
      }
      return true;
    }
    if (state.phase === 'power') {
      if (state.power === 'investigate') {
        return !state.you.investigated.includes(target.uid);
      }
      return state.power === 'election' || state.power === 'bullet';
    }
    return false;
  };

  const buildPlayerSlot = (
    player: PublicPlayer,
    snapshot: GameSnapshot,
    votes: Map<number, boolean>,
  ): HTMLElement => {
    const slot = el('div', {
      className: 'player-slot',
      attrs: { id: `ps${player.uid}`, 'data-uid': String(player.uid) },
    });
    const avatar = el('span', { className: 'avatar image' });
    const vote = el('div', { className: 'vote' });
    vote.style.display = 'none';
    avatar.append(vote);

    const revealed = snapshot.revealedRoles?.find((entry) => entry.uid === player.uid)?.role;
    if (revealed) {
      avatar.classList.add(...roleClass(revealed).split(' '));
    } else if (player.uid === myUid) {
      avatar.classList.add(...roleClass(snapshot.you.role).split(' '));
    } else if (snapshot.you.teammates.includes(player.uid)) {
      avatar.classList.add('fascist');
      if (player.uid === snapshot.you.hitlerUid) {
        avatar.classList.add('hitler');
      }
    } else {
      const known = snapshot.you.knownParties.find((entry) => entry.uid === player.uid);
      if (known) {
        avatar.classList.add(known.party);
      }
    }

    const details = el('div', { className: 'details' });
    details.append(el('h2', { text: `${player.name} [${player.index + 1}]` }));
    const typing = el('span', { className: 'typing icon', text: '💬' });
    typing.style.display = 'none';
    const talking = el('span', { className: 'talking icon', text: '🎙' });
    talking.style.display = 'none';
    details.append(typing, talking);

    const contents = el('div', { className: 'contents' });
    contents.append(details, el('div', { className: 'chat' }));
    slot.append(avatar, contents);

    if (player.index === snapshot.presidentIndex || player.index === snapshot.chancellorIndex) {
      slot.classList.add('elect');
    }
    if (!player.alive) {
      slot.classList.add('killed');
    }
    if (!player.connected) {
      slot.classList.add('disconnected');
      slot.style.opacity = player.alive ? '0.6' : '';
    }
    if (canSelect(player)) {
      slot.classList.add('choose');
    }
    if (player.uid === myUid) {
      slot.classList.add('local');
    }

    const recordedVote = votes.get(player.uid);
    if (recordedVote != null) {
      vote.style.display = '';
      vote.textContent = recordedVote ? 'Ja!' : 'Nein!';
      vote.classList.add(recordedVote ? 'yes' : 'no');
    } else if (snapshot.phase === 'voting' && snapshot.votedUids.includes(player.uid)) {
      vote.style.display = '';
      vote.textContent = 'voted';
    }

    return slot;
  };

  const renderPlayers = (snapshot: GameSnapshot): void => {
    const container = must('players');
    clear(container);
    const votes = lastVote(snapshot);
    const center = Math.ceil(snapshot.players.length / 2);
    const top = el('div', { className: 'player-section' });
    const bottom = el('div', { className: 'player-section bottom' });
    let current = top;
    let floatIndex = 0;

    snapshot.players.forEach((player, index) => {
      if (index === center) {
        current = bottom;
      }
      const slot = buildPlayerSlot(player, snapshot, votes);
      const floatClass = floatIndex % 2 === 0 ? 'left' : 'right';
      slot.classList.add(...floatClass.split(' '));
      current.append(slot);
      floatIndex += 1;
    });

    container.append(top, bottom);
  };

  // ---------------------------------------------------------------------------
  // Directive
  // ---------------------------------------------------------------------------

  const renderDirective = (snapshot: GameSnapshot): void => {
    const player = me();
    const president = playerByUid(snapshot.players[snapshot.presidentIndex]?.uid ?? -1);
    const chancellor =
      snapshot.chancellorIndex != null
        ? snapshot.players.find((entry) => entry.index === snapshot.chancellorIndex)
        : undefined;
    const isPresident = player != null && player.index === snapshot.presidentIndex;
    const isChancellor = chancellor != null && chancellor.uid === myUid;

    let directive = '';
    switch (snapshot.phase) {
      case 'chancellor':
        directive = isPresident
          ? 'Choose your Chancellor'
          : `Waiting for ${president?.name ?? 'the president'} to choose their chancellor`;
        break;
      case 'voting':
        if (player?.alive && !snapshot.votedUids.includes(myUid)) {
          directive = `Vote on President ${president?.name ?? '?'} and Chancellor ${chancellor?.name ?? '?'}`;
        } else {
          directive = 'Waiting for the votes...';
        }
        break;
      case 'president-discard':
        directive = isPresident
          ? 'Choose a policy to discard'
          : 'Waiting for the president to discard a policy';
        break;
      case 'chancellor-enact':
        directive = isChancellor
          ? `Select a policy to enact${snapshot.vetoUnlocked ? ', or request a veto' : ''}`
          : 'Waiting for the Chancellor to enact a policy';
        break;
      case 'veto-request':
        directive = isPresident
          ? "Confirm or override the Chancellor's veto request"
          : 'The Chancellor is requesting a veto, awaiting confirmation';
        break;
      case 'power':
        if (isPresident) {
          directive =
            snapshot.power === 'peek'
              ? snapshot.you.peek
                ? 'Peek at the next 3 policies. Click continue when ready'
                : 'Peek at the next 3 policies'
              : snapshot.power === 'investigate'
                ? 'Choose a player to investigate'
                : snapshot.power === 'election'
                  ? 'Choose the next presidential candidate'
                  : 'Choose a player to kill';
        } else {
          directive = 'Waiting for the president to use their power';
        }
        break;
      case 'finished':
        directive = 'GAME OVER';
        break;
      default:
        directive = '';
    }

    const game = must('s-game');
    game.classList.toggle('directive', directive !== '');
    must('directive').textContent = directive;
  };

  // ---------------------------------------------------------------------------
  // Public render
  // ---------------------------------------------------------------------------

  const render = (snapshot: GameSnapshot): void => {
    state = snapshot;
    myUid = getUser()?.id ?? myUid;

    renderPlayers(snapshot);
    renderBoard(snapshot);
    renderCards(snapshot);
    renderDirective(snapshot);
    processHistory(snapshot);

    if (!snapshot.finished && snapshot.gid !== shownStartGid) {
      shownStartGid = snapshot.gid;
      showStartOverlay(snapshot);
    }
    if (snapshot.finished && snapshot.gid !== shownVictoryGid) {
      shownVictoryGid = snapshot.gid;
      showVictoryOverlay(snapshot);
    }
  };

  const receiveChat = (message: ChatMessage): void => {
    appendChat({ type: 'chat', ...message });
  };

  const receiveTyping = (payload: { uid: number; on: boolean }): void => {
    const slot = byId(`ps${payload.uid}`);
    const icon = slot?.querySelector<HTMLElement>('.typing');
    if (!icon) {
      return;
    }
    icon.style.display = payload.on ? '' : 'none';
    const existing = typingTimers.get(payload.uid);
    if (existing) {
      clearTimeout(existing);
    }
    if (payload.on) {
      typingTimers.set(
        payload.uid,
        setTimeout(() => {
          icon.style.display = 'none';
          typingTimers.delete(payload.uid);
        }, 2500),
      );
    }
  };

  const reset = (): void => {
    hideOverlay();
    state = null;
    processedGid = null;
    processedHistoryLength = 0;
    shownStartGid = null;
    shownVictoryGid = null;
    renderedChats.clear();
    const overlayChat = byId('overlay-chat');
    if (overlayChat) {
      clear(overlayChat);
    }
  };

  // ---------------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------------

  byId('players')?.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('.player-slot.choose');
    if (!target || !state) {
      return;
    }
    const uid = Number(target.getAttribute('data-uid'));
    if (!Number.isFinite(uid)) {
      return;
    }
    if (state.phase === 'chancellor') {
      getSocket()?.emit('game:chancellor', { uid }, onAck);
    } else if (state.phase === 'power' && state.power) {
      getSocket()?.emit('game:power', { uid }, onAck);
    }
  });

  byId('cards-vote')?.addEventListener('click', (event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('.card');
    if (!card) {
      return;
    }
    getSocket()?.emit('game:vote', { up: card.getAttribute('data-vote') === 'true' }, onAck);
  });

  byId('cards-veto')?.addEventListener('click', (event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('.card');
    if (!card) {
      return;
    }
    getSocket()?.emit('game:policy', { veto: card.getAttribute('data-veto') === 'true' }, onAck);
  });

  byId('cards-policy')?.addEventListener('click', (event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('.card');
    if (!card || !state) {
      return;
    }
    if (card.getAttribute('data-veto') === 'true') {
      getSocket()?.emit('game:policy', { veto: true }, onAck);
      return;
    }
    const index = card.getAttribute('data-index');
    if (index == null) {
      return;
    }
    getSocket()?.emit('game:policy', { index: Number(index) }, onAck);
  });

  byId('cards-options')?.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('button[data-action]');
    if (!button) {
      return;
    }
    const action = button.getAttribute('data-action');
    if (action === 'peek-start' || action === 'peek-continue') {
      getSocket()?.emit('game:power', {}, onAck);
    }
  });

  const chatInput = byId<HTMLInputElement>('i-chat');
  chatInput?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') {
      return;
    }
    const message = chatInput.value.trim();
    if (!message) {
      return;
    }
    getSocket()?.emit('chat:send', { message });
    chatInput.value = '';
    getSocket()?.emit('chat:typing', { on: false });
  });
  chatInput?.addEventListener('input', () => {
    getSocket()?.emit('chat:typing', { on: (chatInput.value.length ?? 0) > 0 });
  });

  byId('menu-button')?.addEventListener('click', () => {
    if (must('overlay').style.display === 'none') {
      showOverlaySection('menu');
    } else {
      hideOverlay();
    }
  });

  $('#overlay')?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('#overlay-continue')) {
      hideOverlay();
    } else if (target.closest('.menu-feedback')) {
      showOverlaySection('feedback');
    } else if (target.closest('.menu-back')) {
      showOverlaySection('menu');
    }
  });

  byId('menu-rename')?.addEventListener('click', openProfileDialog);
  byId('menu-about')?.addEventListener('click', () => showOverlaySection('about'));
  byId('menu-cancel')?.addEventListener('click', () => hideOverlay());

  byId('menu-quit')?.addEventListener('click', () => {
    if (!state) {
      hideOverlay();
      return;
    }
    const confirmed = window.confirm(
      state.finished ? 'Return to the lobby?' : 'Are you sure you want to abandon this game?',
    );
    if (!confirmed) {
      return;
    }
    const socket = getSocket();
    if (!socket) {
      return;
    }
    socket.emit('game:quit', (error?: string) => {
      if (error) {
        toast(error);
        return;
      }
      reset();
      socket.emit('lobby:join');
    });
  });

  byId('feedback-submit')?.addEventListener('click', () => {
    const typeSelect = byId<HTMLSelectElement>('i-feedback-type');
    const bodyInput = byId<HTMLTextAreaElement>('i-feedback-body');
    const type = typeSelect?.value ?? '';
    const body = bodyInput?.value.trim() ?? '';
    if (!type || type === 'default') {
      toast('Please select a report type.');
      return;
    }
    if (body.length < 6) {
      toast('Please enter some feedback.');
      return;
    }
    getSocket()?.emit('feedback:send', { type, body }, (ok: boolean) => {
      if (!ok) {
        toast('Could not send feedback, please try again.');
        return;
      }
      if (bodyInput) {
        bodyInput.value = '';
      }
      if (typeSelect) {
        typeSelect.value = 'default';
      }
      toast('Thank you! Your feedback has been recorded.');
      showOverlaySection('menu');
    });
  });

  return {
    render,
    receiveChat,
    receiveTyping,
    notice: (message: string) => toast(message),
    reset,
  };
};
