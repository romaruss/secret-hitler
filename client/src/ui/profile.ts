import { byId, toast } from '../dom';
import { getToken, getUser, saveSession } from '../session';
import { getSocket } from '../socket';

const NAME_PATTERN = /^[A-Za-z0-9_]{3,12}$/;

let saving = false;

export const setDisplayedName = (name: string): void => {
  const nodes = ['lobby-profile-name', 'menu-profile-name', 'profile-current-name'];
  for (const id of nodes) {
    const node = byId(id);
    if (node) {
      node.textContent = name;
    }
  }
};

const setError = (message: string): void => {
  const node = byId('profile-error');
  if (node) {
    node.textContent = message;
  }
};

const closeDialog = (): void => {
  const dialog = byId('profile-dialog');
  if (dialog) {
    dialog.style.display = 'none';
  }
  setError('');
};

export const openProfileDialog = (): void => {
  const dialog = byId('profile-dialog');
  const input = byId<HTMLInputElement>('i-profile-name');
  const saveButton = byId<HTMLButtonElement>('profile-save');
  const user = getUser();
  setDisplayedName(user?.name ?? '');
  saving = false;
  if (saveButton) {
    saveButton.disabled = false;
    saveButton.textContent = 'Save name';
  }
  if (input) {
    input.value = user?.name ?? '';
  }
  setError('');
  if (dialog) {
    dialog.style.display = '';
  }
  requestAnimationFrame(() => {
    input?.focus();
    input?.select();
  });
};

const submit = (): void => {
  const input = byId<HTMLInputElement>('i-profile-name');
  const name = input?.value.trim() ?? '';
  if (!NAME_PATTERN.test(name)) {
    setError('Pick a name with 3-12 letters, numbers or underscores.');
    return;
  }
  const socket = getSocket();
  if (!socket?.connected) {
    setError('Connection lost. Please try again.');
    return;
  }
  if (saving) {
    return;
  }
  saving = true;
  const saveButton = byId<HTMLButtonElement>('profile-save');
  if (saveButton) {
    saveButton.disabled = true;
    saveButton.textContent = 'Saving...';
  }
  setError('');
  socket.emit('profile:rename', { name }, (result) => {
    saving = false;
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = 'Save name';
    }
    if (!result.ok) {
      setError(result.error);
      input?.focus();
      return;
    }
    const token = getToken();
    if (token) {
      saveSession(token, result.user);
    }
    setDisplayedName(result.user.name);
    closeDialog();
    toast(`Name updated to ${result.user.name}`);
  });
};

export const initProfile = (): void => {
  const dialog = byId('profile-dialog');
  if (!dialog) {
    return;
  }
  byId('profile-save')?.addEventListener('click', submit);
  byId('profile-cancel')?.addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.dataset.profileClose != null) {
      closeDialog();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && dialog.style.display !== 'none') {
      closeDialog();
    }
  });
  byId<HTMLInputElement>('i-profile-name')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  });
  setDisplayedName(getUser()?.name ?? '');
};
