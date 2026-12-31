import { escapeHtml } from './utils.js';

function layer() {
  return window.layui.layer;
}

export function toast(message, icon = 1, time) {
  const duration = time ?? (icon === 2 || icon === 0 ? 3000 : 1800);
  layer().msg(escapeHtml(message), { icon, time: duration, offset: 't' });
}

export function loading(message = '正在加载...') {
  return layer().load(0, { shade: [0.35, '#000000'] });
}

export function closeLoading(index) {
  if (index !== undefined && index !== null) layer().close(index);
}

export function normalizeMessage(message) {
  return escapeHtml(message).replace(/\n/g, '<br>');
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
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    layer().open({
      type: 0,
      title: escapeHtml(title),
      icon,
      content: `<div class="dialog-message">${normalizeMessage(message)}</div>`,
      btn: [okText, cancelText],
      area: [`${width}px`, 'auto'],
      shadeClose: true,
      anim: 3,
      success(layero) {
        if (danger) {
          layero.find('.layui-layer-btn0').addClass('ui-btn-danger');
        }
      },
      btn1(index) {
        settle(true);
        layer().close(index);
      },
      btn2(index) {
        settle(false);
        layer().close(index);
      },
      cancel() {
        settle(false);
      },
      end() {
        settle(false);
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
    layer().open({
      type: 1,
      title: escapeHtml(title),
      area: [`${width}px`, 'auto'],
      shadeClose: true,
      anim: 3,
      content: `<div class="ui-prompt"><input type="text" class="ui-input ui-prompt-input" placeholder="${escapeHtml(placeholder)}" autocomplete="off" spellcheck="false"></div>`,
      success(layero, index) {
        inputEl = layero[0].querySelector('.ui-prompt-input');
        inputEl.value = initialValue;
        setTimeout(() => {
          inputEl.focus();
          inputEl.select();
        }, 30);
        inputEl.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            const value = inputEl.value.trim();
            if (!value) {
              inputEl.focus();
              return;
            }
            settle(value);
            layer().close(index);
          }
        });
      },
      btn: [okText, cancelText],
      btn1(index) {
        const value = inputEl ? inputEl.value.trim() : '';
        if (!value) {
          inputEl?.focus();
          return;
        }
        settle(value);
        layer().close(index);
      },
      btn2(index) {
        settle(null);
        layer().close(index);
      },
      cancel() {
        settle(null);
      },
      end() {
        settle(null);
      },
    });
  });
}

export function infoDialog(title, htmlContent, options = {}) {
  const width = Math.min(options.width || 560, window.innerWidth - 32);
  layer().open({
    type: 1,
    title: escapeHtml(title),
    area: [`${width}px`, 'auto'],
    shadeClose: true,
    anim: 3,
    content: `<div class="dialog-content">${htmlContent}</div>`,
  });
}
