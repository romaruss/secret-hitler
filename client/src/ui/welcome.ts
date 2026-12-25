import { api, ApiError } from '../api';
import { byId, must, setVisible } from '../dom';
import type { AuthResult } from '@shared/protocol';

type Panel = 'start' | 'confirm' | 'register';

const showPanel = (panel: Panel): void => {
  for (const name of ['start', 'confirm', 'register'] as Panel[]) {
    setVisible(byId(`signin-${name}`), name === panel);
  }
};

const setError = (message: string): void => {
  const node = byId('signin-error');
  if (node) {
    node.textContent = message;
  }
};

const clearError = (): void => setError('');

export const initWelcome = (onAuthenticated: (result: AuthResult) => void): void => {
  const splash = must('welcome-splash');
  const signin = must('welcome-signin');
  const emailInput = byId<HTMLInputElement>('i-signin-email');
  const passkeyInput = byId<HTMLInputElement>('i-signin-passkey');
  const nameInput = byId<HTMLInputElement>('i-signin-name');

  let submittedEmail = '';

  byId('start-playing')?.addEventListener('click', () => {
    setVisible(splash, false);
    setVisible(signin, true);
    showPanel('start');
    clearError();
    emailInput?.focus();
  });

  byId('signin-back')?.addEventListener('click', () => {
    setVisible(signin, false);
    setVisible(splash, true);
  });

  for (const button of Array.from(document.querySelectorAll('.signin-restart'))) {
    button.addEventListener('click', () => {
      showPanel('start');
      clearError();
      emailInput?.focus();
    });
  }

  byId('guest-login')?.addEventListener('click', async () => {
    clearError();
    try {
      const result = await api<AuthResult>('/api/auth/guest', {});
      onAuthenticated(result);
    } catch (error) {
      setError(error instanceof ApiError ? error.message : 'Could not sign in as guest');
    }
  });

  const submitEmail = async (): Promise<void> => {
    const email = emailInput?.value.trim() ?? '';
    if (!email) {
      setError('Please enter your email address.');
      return;
    }
    clearError();
    try {
      const result = await api<{ registered: boolean }>('/api/auth/start', { email });
      submittedEmail = email;
      for (const node of Array.from(document.querySelectorAll('.signin-email-address'))) {
        node.textContent = email;
      }
      if (result.registered) {
        showPanel('confirm');
        passkeyInput?.focus();
      } else {
        showPanel('register');
        nameInput?.focus();
      }
    } catch (error) {
      setError(error instanceof ApiError ? error.message : 'Could not start sign in');
    }
  };

  const submitPasskey = async (): Promise<void> => {
    const passkey = passkeyInput?.value.trim() ?? '';
    if (!/^\d{6}$/.test(passkey)) {
      setError('The passcode must be 6 digits.');
      return;
    }
    clearError();
    try {
      const result = await api<AuthResult>('/api/auth/verify', {
        email: submittedEmail,
        code: passkey,
      });
      onAuthenticated(result);
    } catch (error) {
      setError(error instanceof ApiError ? error.message : 'Could not verify the passcode');
    }
  };

  const submitRegister = async (): Promise<void> => {
    const name = nameInput?.value.trim() ?? '';
    if (!/^[A-Za-z0-9_]{3,12}$/.test(name)) {
      setError('Pick a name with 3-12 letters, numbers or underscores.');
      return;
    }
    clearError();
    try {
      const result = await api<AuthResult>('/api/auth/register', {
        email: submittedEmail,
        name,
      });
      onAuthenticated(result);
    } catch (error) {
      setError(error instanceof ApiError ? error.message : 'Could not create the account');
    }
  };

  byId('signin-email-submit')?.addEventListener('click', () => void submitEmail());
  byId('signin-passkey-submit')?.addEventListener('click', () => void submitPasskey());
  byId('signin-register-submit')?.addEventListener('click', () => void submitRegister());

  emailInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submitEmail();
    }
  });
  passkeyInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submitPasskey();
    }
  });
  nameInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submitRegister();
    }
  });

  // Hide signin panel if the page was loaded directly on the splash.
  setVisible(signin, false);
  setVisible(splash, true);
  showPanel('start');
};
