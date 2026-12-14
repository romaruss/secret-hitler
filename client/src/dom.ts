export const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T | null => root.querySelector<T>(selector);

export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T[] => Array.from(root.querySelectorAll<T>(selector));

export const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null;

export const must = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const element = byId<T>(id);
  if (!element) {
    throw new Error(`Missing element #${id}`);
  }
  return element;
};

type ElOptions = {
  className?: string;
  text?: string;
  attrs?: Record<string, string>;
  children?: (Node | string)[];
};

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElOptions = {},
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (options.className) {
    node.className = options.className;
  }
  if (options.text != null) {
    node.textContent = options.text;
  }
  if (options.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      node.setAttribute(key, value);
    }
  }
  if (options.children) {
    for (const child of options.children) {
      node.append(child);
    }
  }
  return node;
};

export const clear = (node: Element): void => {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
};

export const setVisible = (node: HTMLElement | null, visible: boolean): void => {
  if (node) {
    node.style.display = visible ? '' : 'none';
  }
};

export const showView = (name: 'welcome' | 'lobby' | 'game'): void => {
  for (const section of $$<HTMLElement>('body > section')) {
    section.style.display = section.id === `s-${name}` ? '' : 'none';
  }
};

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const toast = (message: string): void => {
  let node = byId('app-toast');
  if (!node) {
    node = el('div', {
      attrs: { id: 'app-toast' },
    });
    Object.assign(node.style, {
      position: 'fixed',
      top: '56px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '9999',
      background: '#393734',
      color: '#F7E2C0',
      padding: '10px 18px',
      borderRadius: '6px',
      boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
      maxWidth: '90vw',
      textAlign: 'center',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(node);
  }
  node.textContent = message;
  node.style.display = '';
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(() => {
    if (node) {
      node.style.display = 'none';
    }
  }, 3500);
};
