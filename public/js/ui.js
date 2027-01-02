import { escapeHtml } from './utils.js';
import { createSpinnerSvg } from './motion.js';

let overlaySeq = 0;
const activeLoaders = new Map();

function getSnackbarStack() {
  let stack = document.getElementById('m3-snackbar-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'm3-snackbar-stack';
    stack.className = 'm3-snackbar-stack';
    stack.setAttribute('aria-live', 'polite');
    stack.setAttribute('aria-atomic', 'false');
    document.body.appendChild(stack);
  }
  return stack;
}

function getDialogRoot() {
  let root = document.getElementById('m3-dialog-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'm3-dialog-root';
    root.className = 'm3-dialog-root';
    document.body.appendChild(root);
  }
  return root;
}

function resolveToastMeta(icon) {
  if (icon === 1) return { symbol: 'check_circle', cls: 'is-success' };
  if (icon === 2) return { symbol: 'error', cls: 'is-error' };
  if (icon === 3 || icon === 7) return { symbol: 'warning', cls: 'is-warn' };
  return { symbol: 'info', cls: 'is-info' };
}

export function toast(message, icon = 1, time) {
  const duration = time ?? (icon === 2 || icon === 0 ? 3200 : 2200);
  const stack = getSnackbarStack();
  const meta = resolveToastMeta(icon);

  const el = document.createElement('div');
  el.className = `m3-snackbar ${meta.cls}`;
  el.setAttribute('role', icon === 2 ? 'alert' : 'status');
  el.innerHTML = `
    <span class="material-symbols-rounded m3-snackbar-icon" aria-hidden="true">${meta.symbol}</span>
    <span class="m3-snackbar-text">${escapeHtml(message)}</span>
  `;

  stack.appendChild(el);

  // Limit visible snackbars to 4
  while (stack.children.length > 4) {
    stack.firstElementChild?.remove();
  }

  let closed = false;
  const dismiss = () => {
    if (closed) return;
    closed = true;
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 220);
  };

  el.addEventListener('click', dismiss);
  setTimeout(dismiss, duration);
}

export function loading(message = '正在加载...') {
  const id = ++overlaySeq;
  const root = getDialogRoot();

  const scrim = document.createElement('div');
  scrim.className = 'm3-scrim m3-loader-scrim';
  scrim.innerHTML = `
    <div class="m3-loader-card" role="progressbar" aria-label="${escapeHtml(message)}">
      ${createSpinnerSvg('m3-spinner m3-spinner-md')}
      ${message ? `<span class="m3-loader-text">${escapeHtml(message)}</span>` : ''}
    </div>
  `;

  root.appendChild(scrim);
  activeLoaders.set(id, scrim);
  return id;
}

export function updateLoading(index, message) {
  if (index === undefined || index === null) return;
  const scrim = activeLoaders.get(index);
  if (!scrim) return;
  const textEl = scrim.querySelector('.m3-loader-text');
  if (textEl) textEl.textContent = message;
}

export function closeLoading(index) {
  if (index === undefined || index === null) return;
  const scrim = activeLoaders.get(index);
  if (!scrim) return;
  activeLoaders.delete(index);
  scrim.classList.add('is-leaving');
  setTimeout(() => scrim.remove(), 200);
}

export function normalizeMessage(message) {
  return escapeHtml(message).replace(/\n/g, '<br>');
}

function openM3Dialog({
  title,
  iconName = '',
  iconTone = '',
  bodyHtml = '',
  buttons = [],
  width = 420,
  showClose = false,
  shadeClose = true,
  onOpen,
  onCancel,
}) {
  const root = getDialogRoot();
  const scrim = document.createElement('div');
  scrim.className = 'm3-scrim';

  const dialog = document.createElement('div');
  dialog.className = 'm3-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', title || '对话框');
  dialog.style.width = `min(${width}px, calc(100vw - 32px))`;

  const headerIcon = iconName
    ? `<div class="m3-dialog-icon ${iconTone}"><span class="material-symbols-rounded" aria-hidden="true">${iconName}</span></div>`
    : '';
  const closeBtnHtml = showClose
    ? `<button type="button" class="icon-btn m3-dialog-close" title="关闭" aria-label="关闭"><span class="material-symbols-rounded">close</span></button>`
    : '';

  const actionsHtml = buttons.length
    ? `<div class="m3-dialog-actions">${buttons.map((btn, i) => `
        <button type="button" class="m3-btn ${btn.variant || 'text'}" data-btn-idx="${i}">
          ${escapeHtml(btn.label)}
        </button>
      `).join('')}</div>`
    : '';

  dialog.innerHTML = `
    <div class="m3-dialog-header${showClose ? ' has-close' : ''}">
      ${headerIcon}
      <h2 class="m3-dialog-title">${escapeHtml(title)}</h2>
      ${closeBtnHtml}
    </div>
    <div class="m3-dialog-body">${bodyHtml}</div>
    ${actionsHtml}
  `;

  scrim.appendChild(dialog);
  root.appendChild(scrim);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    scrim.classList.add('is-leaving');
    setTimeout(() => scrim.remove(), 200);
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel?.();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  if (shadeClose) {
    scrim.addEventListener('pointerdown', (event) => {
      if (event.target === scrim) {
        onCancel?.();
        close();
      }
    });
  }

  dialog.querySelector('.m3-dialog-close')?.addEventListener('click', () => {
    onCancel?.();
    close();
  });

  dialog.querySelectorAll('[data-btn-idx]').forEach((btnEl) => {
    const idx = Number(btnEl.dataset.btnIdx);
    const cfg = buttons[idx];
    btnEl.addEventListener('click', () => {
      const shouldClose = cfg.onClick?.(close);
      if (shouldClose !== false) close();
    });
  });

  onOpen?.(dialog, close);
  return { dialog, close };
}

export function confirmDialog(message, options = {}) {
  const {
    title = '请确认',
    okText = '确定',
    cancelText = '取消',
    icon = 3,
    danger = false,
  } = options;
  const width = Math.min(420, window.innerWidth - 32);

  let iconName = 'help';
  let iconTone = 'is-primary';
  if (danger) {
    iconName = 'warning';
    iconTone = 'is-danger';
  } else if (icon === 2) {
    iconName = 'error';
    iconTone = 'is-danger';
  } else if (icon === 1) {
    iconName = 'check_circle';
    iconTone = 'is-success';
  }

  return new Promise((resolve) => {
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    openM3Dialog({
      title,
      iconName,
      iconTone,
      width,
      bodyHtml: `<div class="dialog-message">${normalizeMessage(message)}</div>`,
      buttons: [
        {
          label: cancelText,
          variant: 'text',
          onClick: () => settle(false),
        },
        {
          label: okText,
          variant: danger ? 'danger' : 'filled',
          onClick: () => settle(true),
        },
      ],
      onCancel: () => settle(false),
      onOpen: (dialog) => {
        const primaryBtn = dialog.querySelector('[data-btn-idx="1"]');
        setTimeout(() => primaryBtn?.focus({ preventScroll: true }), 40);
      },
    });
  });
}

export function promptDialog(title, initialValue = '', options = {}) {
  const { placeholder = '', okText = '确定', cancelText = '取消' } = options;
  const width = Math.min(420, window.innerWidth - 32);

  return new Promise((resolve) => {
    let settled = false;
    let inputEl = null;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const submitValue = (close) => {
      const value = inputEl ? inputEl.value.trim() : '';
      if (!value) {
        inputEl?.classList.remove('is-shake');
        void inputEl?.offsetWidth;
        inputEl?.classList.add('is-shake');
        inputEl?.focus();
        return false;
      }
      settle(value);
      close?.();
      return true;
    };

    openM3Dialog({
      title,
      iconName: 'edit',
      iconTone: 'is-primary',
      width,
      bodyHtml: `<div class="ui-prompt"><input type="text" class="ui-input ui-prompt-input" placeholder="${escapeHtml(placeholder)}" autocomplete="off" spellcheck="false"></div>`,
      buttons: [
        {
          label: cancelText,
          variant: 'text',
          onClick: () => settle(null),
        },
        {
          label: okText,
          variant: 'filled',
          onClick: (close) => submitValue(close),
        },
      ],
      onCancel: () => settle(null),
      onOpen: (dialog, close) => {
        inputEl = dialog.querySelector('.ui-prompt-input');
        inputEl.value = initialValue;
        setTimeout(() => {
          inputEl.focus();
          inputEl.select();
        }, 40);
        inputEl.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            submitValue(close);
          }
        });
      },
    });
  });
}

export function infoDialog(title, htmlContent, options = {}) {
  const width = Math.min(options.width || 620, window.innerWidth - 32);
  openM3Dialog({
    title,
    width,
    showClose: true,
    bodyHtml: `<div class="dialog-content">${htmlContent}</div>`,
    buttons: [
      {
        label: '关闭',
        variant: 'tonal',
      },
    ],
  });
}
