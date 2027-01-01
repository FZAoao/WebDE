import {
  escapeHtml,
  normalizePath,
  isWithin,
} from '../utils.js';
import {
  TerminalEmulator,
  DEFAULT_BG,
  DEFAULT_FG,
  paletteColor,
  FLAG_BOLD,
  FLAG_DIM,
  FLAG_ITALIC,
  FLAG_UNDERLINE,
  FLAG_INVERSE,
  FLAG_HIDDEN,
  FLAG_STRIKE,
} from '../term/emulator.js';

const QUICK_COMMANDS = [
  'uptime',
  'df -h',
  'free -h',
  'ls -la',
  'uname -a',
  'ps aux --sort=-%cpu | head -n 12',
];

const FUNCTION_KEYS = {
  F1: '\x1bOP',
  F2: '\x1bOQ',
  F3: '\x1bOR',
  F4: '\x1bOS',
  F5: '\x1b[15~',
  F6: '\x1b[17~',
  F7: '\x1b[18~',
  F8: '\x1b[19~',
  F9: '\x1b[20~',
  F10: '\x1b[21~',
  F11: '\x1b[23~',
  F12: '\x1b[24~',
};

const BLANK_CELL = Object.freeze({ ch: ' ', width: 1, fg: null, bg: null, flags: 0 });

function resolveColor(value) {
  return typeof value === 'number' ? paletteColor(value) : value;
}

function isWordChar(ch) {
  return /[A-Za-z0-9_\u00A0-\uFFFF.\/~:@%+\-=]/.test(ch);
}

function mount(container, ctx) {
  const session = ctx.session || {};
  const root = session.root || '/';
  const home = session.home || root;

  let initialCwd = root;
  if (ctx.args?.cwd && isWithin(root, ctx.args.cwd)) initialCwd = normalizePath(ctx.args.cwd);
  else if (isWithin(root, home)) initialCwd = normalizePath(home);

  container.innerHTML = `
    <div class="terminal-app">
      <div class="term-toolbar">
        <div class="term-chips">
          ${QUICK_COMMANDS.map((cmd) => `<button type="button" class="term-chip" data-cmd="${escapeHtml(cmd)}">${escapeHtml(cmd)}</button>`).join('')}
        </div>
        <div class="term-actions">
          <button type="button" class="term-action term-copy" title="复制选中内容 (Ctrl+Shift+C)" aria-label="复制">
            <span class="material-symbols-rounded" aria-hidden="true">content_copy</span><span>复制</span>
          </button>
          <button type="button" class="term-action term-paste" title="粘贴 (Ctrl+Shift+V)" aria-label="粘贴">
            <span class="material-symbols-rounded" aria-hidden="true">content_paste</span><span>粘贴</span>
          </button>
          <button type="button" class="term-action term-clear" title="清屏 (Ctrl+L)" aria-label="清屏">
            <span class="material-symbols-rounded" aria-hidden="true">delete_sweep</span><span>清屏</span>
          </button>
          <button type="button" class="term-action term-restart" title="重启终端会话" aria-label="重启终端">
            <span class="material-symbols-rounded" aria-hidden="true">restart_alt</span><span>重启</span>
          </button>
        </div>
      </div>
      <div class="term-stage">
        <canvas class="term-canvas" aria-label="终端屏幕"></canvas>
        <textarea class="term-input-proxy" aria-label="终端输入" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
        <div class="term-scrollbar is-hidden" aria-hidden="true"><div class="term-scrollbar-thumb"></div></div>
        <div class="term-overlay" hidden>
          <div class="term-overlay-card">
            <span class="material-symbols-rounded term-overlay-icon" aria-hidden="true">terminal</span>
            <div class="term-overlay-title"></div>
            <div class="term-overlay-msg"></div>
            <button type="button" class="term-overlay-btn">重新连接</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const appEl = container.querySelector('.terminal-app');
  const stage = container.querySelector('.term-stage');
  const canvas = container.querySelector('.term-canvas');
  const g = canvas.getContext('2d');
  const proxy = container.querySelector('.term-input-proxy');
  const scrollbar = container.querySelector('.term-scrollbar');
  const thumb = container.querySelector('.term-scrollbar-thumb');
  const overlay = container.querySelector('.term-overlay');
  const overlayTitle = container.querySelector('.term-overlay-title');
  const overlayMsg = container.querySelector('.term-overlay-msg');
  const overlayBtn = container.querySelector('.term-overlay-btn');
  const chipsEl = container.querySelector('.term-chips');
  const copyBtn = container.querySelector('.term-copy');
  const pasteBtn = container.querySelector('.term-paste');
  const clearBtn = container.querySelector('.term-clear');
  const restartBtn = container.querySelector('.term-restart');

  const PAD_X = 10;
  const PAD_Y = 8;
  const RESERVED_RIGHT = 12;
  const listeners = [];
  const addListener = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    listeners.push(() => target.removeEventListener(type, handler, options));
  };

  let destroyed = false;
  let ws = null;
  let wsOpen = false;
  let started = false;
  let ready = false;
  let sessionExited = false;
  let focused = false;
  let composing = false;
  let cols = 80;
  let rows = 24;
  let cellWidth = 8;
  let cellHeight = 18;
  let fontSize = 13;
  let fontFamily = 'monospace';
  let termBg = DEFAULT_BG;
  let termFg = DEFAULT_FG;
  let cssWidth = 0;
  let cssHeight = 0;
  let dpr = 1;
  let scrollOffset = 0;
  let selection = null;
  let drag = null;
  let mouseDown = null;
  let scrollDrag = null;
  let renderPending = false;
  let cursorPhase = true;
  let blinkTimer = null;
  let decoder = new TextDecoder('utf-8');
  const fontCache = new Map();
  let emulator = null;
  let resizeObserver = null;

  function setTitleFromShell(title) {
    const short = title.length > 60 ? `${title.slice(0, 57)}...` : title;
    ctx.setTitle(`终端 - ${short}`);
  }

  emulator = new TerminalEmulator({
    cols,
    rows,
    scrollback: 1500,
    onResponse(text) {
      sendRaw(text);
    },
    onTitle(title) {
      setTitleFromShell(title);
    },
    onBell() {
      appEl.classList.remove('term-bell');
      void appEl.offsetWidth;
      appEl.classList.add('term-bell');
    },
    onScrollbackPush(count) {
      if (scrollOffset > 0) {
        scrollOffset = Math.min(emulator.getMaxScrollback(), scrollOffset + count);
        scheduleRender();
      }
    },
    onScrollbackClear() {
      scrollOffset = 0;
      selection = null;
      drag = null;
      scheduleRender();
    },
  });

  function sendControl(message) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(message));
    } catch {
      /* ignore */
    }
  }

  function sendRaw(data) {
    if (typeof data !== 'string' || !data) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const chunkSize = 32 * 1024;
    try {
      if (data.length <= chunkSize) {
        ws.send(JSON.stringify({ type: 'input', data }));
        return;
      }
      for (let i = 0; i < data.length; i += chunkSize) {
        ws.send(JSON.stringify({ type: 'input', data: data.slice(i, i + chunkSize) }));
      }
    } catch {
      /* connection may be closing */
    }
  }

  function kickBlink() {
    cursorPhase = true;
    if (blinkTimer) {
      clearInterval(blinkTimer);
      blinkTimer = null;
      startBlink();
    }
  }

  function sendUserInput(data) {
    if (scrollOffset > 0) {
      scrollOffset = 0;
      scheduleRender();
    }
    kickBlink();
    sendRaw(data);
  }

  function sendPaste(text) {
    if (typeof text !== 'string' || !text) return;
    let data = text.replace(/\r\n/g, '\r').replace(/\n/g, '\r');
    if (emulator.modes.bracketedPaste) {
      data = `\x1b[200~${data}\x1b[201~`;
    }
    sendUserInput(data);
  }

  function focusProxy() {
    if (destroyed) return;
    try {
      proxy.focus({ preventScroll: true });
    } catch {
      proxy.focus();
    }
  }

  function startBlink() {
    if (blinkTimer) {
      clearInterval(blinkTimer);
      blinkTimer = null;
    }
    cursorPhase = true;
    if (destroyed || !focused) return;
    blinkTimer = setInterval(() => {
      if (destroyed || !focused) return;
      if (!emulator.modes.cursorBlink || !emulator.modes.cursorVisible) {
        cursorPhase = true;
        return;
      }
      cursorPhase = !cursorPhase;
      scheduleRender();
    }, 530);
  }

  function stopBlink() {
    if (blinkTimer) {
      clearInterval(blinkTimer);
      blinkTimer = null;
    }
    cursorPhase = true;
  }

  function measureMetrics() {
    const stageStyle = getComputedStyle(stage);
    const rootStyle = getComputedStyle(appEl);
    fontSize = Number.parseFloat(stageStyle.fontSize) || 13;
    fontFamily = stageStyle.fontFamily || 'monospace';
    termBg = rootStyle.backgroundColor || DEFAULT_BG;
    termFg = rootStyle.color || DEFAULT_FG;
    g.font = `${fontSize}px ${fontFamily}`;
    const measured = g.measureText('MMMMMMMMMMMMMMMMMMMM').width / 20;
    cellWidth = Number.isFinite(measured) && measured > 2 ? measured : fontSize * 0.6;
    cellHeight = Math.max(15, Math.round(fontSize * 1.42));
    fontCache.clear();
  }

  function layout() {
    if (destroyed) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    cssWidth = rect.width;
    cssHeight = rect.height;
    measureMetrics();

    const usableWidth = Math.max(80, cssWidth - PAD_X - PAD_X - RESERVED_RIGHT);
    const usableHeight = Math.max(40, cssHeight - PAD_Y - PAD_Y);
    const nextCols = Math.max(10, Math.floor(usableWidth / cellWidth));
    const nextRows = Math.max(3, Math.floor(usableHeight / cellHeight));

    if (nextCols !== cols || nextRows !== rows) {
      cols = nextCols;
      rows = nextRows;
      emulator.resize(cols, rows);
      scrollOffset = Math.min(scrollOffset, emulator.getMaxScrollback());
      selection = null;
      drag = null;
      if (started && ws && ws.readyState === WebSocket.OPEN) {
        sendControl({ type: 'resize', cols, rows });
      }
    }

    dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    const pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
    }
    scheduleRender();
  }

  function scheduleRender() {
    if (destroyed || renderPending) return;
    renderPending = true;
    requestAnimationFrame(() => {
      renderPending = false;
      if (!destroyed) render();
    });
  }

  function getFont(bold, italic) {
    const key = `${bold ? 1 : 0}${italic ? 1 : 0}`;
    let font = fontCache.get(key);
    if (!font) {
      font = `${italic ? 'italic ' : ''}${bold ? '700 ' : ''}${fontSize}px ${fontFamily}`;
      fontCache.set(key, font);
    }
    return font;
  }

  function cellStyle(cell, defaultFg, defaultBg) {
    let fg = cell.fg != null ? resolveColor(cell.fg) : defaultFg;
    let bg = cell.bg != null ? resolveColor(cell.bg) : defaultBg;
    const flags = cell.flags || 0;
    if ((flags & FLAG_BOLD) && typeof cell.fg === 'number' && cell.fg < 8) {
      fg = paletteColor(cell.fg + 8);
    }
    if (flags & FLAG_INVERSE) {
      const swap = fg;
      fg = bg;
      bg = swap;
    }
    return {
      fg,
      bg,
      flags,
      dim: Boolean(flags & FLAG_DIM),
      font: getFont(Boolean(flags & FLAG_BOLD), Boolean(flags & FLAG_ITALIC)),
    };
  }

  function drawTextRun(text, x, topY, widthPx, style) {
    g.font = style.font;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = style.fg;
    const alpha = g.globalAlpha;
    if (style.dim) g.globalAlpha = alpha * 0.62;
    g.fillText(text, x, topY + cellHeight / 2 + 0.5);
    if (style.dim) g.globalAlpha = alpha;
    if (style.flags & FLAG_UNDERLINE) {
      g.fillStyle = style.fg;
      g.fillRect(x, topY + cellHeight - 1.6, widthPx, Math.max(1, 1));
    }
    if (style.flags & FLAG_STRIKE) {
      g.fillStyle = style.fg;
      g.fillRect(x, topY + cellHeight / 2, widthPx, Math.max(1, 1));
    }
  }

  function updateScrollbar() {
    const max = emulator.getMaxScrollback();
    const trackH = scrollbar.clientHeight;
    if (max <= 0 || trackH <= 1) {
      scrollbar.classList.add('is-hidden');
      return;
    }
    scrollbar.classList.remove('is-hidden');
    const total = max + rows;
    const thumbH = Math.max(22, Math.min(trackH - 2, (trackH * rows) / Math.max(rows, total)));
    const usable = Math.max(1, trackH - thumbH);
    const top = max > 0 ? ((max - scrollOffset) / max) * usable : 0;
    thumb.style.height = `${thumbH}px`;
    thumb.style.transform = `translateY(${top}px)`;
  }

  function getSelectionRange() {
    if (!selection) return null;
    const ai = emulator.getLineIndex(selection.anchor.line);
    const bi = emulator.getLineIndex(selection.focus.line);
    if (ai < 0 || bi < 0) return null;
    let start = selection.anchor;
    let end = selection.focus;
    let si = ai;
    let ei = bi;
    if (si > ei || (si === ei && start.col > end.col)) {
      start = selection.focus;
      end = selection.anchor;
      si = bi;
      ei = ai;
    }
    return { start, end, startIdx: si, endIdx: ei };
  }

  function render() {
    if (destroyed) return;
    const max = emulator.getMaxScrollback();
    if (scrollOffset > max) scrollOffset = max;
    if (scrollOffset < 0) scrollOffset = 0;

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssWidth, cssHeight);

    const reverse = emulator.modes.reverseVideo;
    const defaultFg = reverse ? termBg : termFg;
    const defaultBg = reverse ? termFg : termBg;
    g.fillStyle = defaultBg;
    g.fillRect(0, 0, cssWidth, cssHeight);

    const visible = emulator.getVisibleLines(scrollOffset);
    const baseIndex = emulator.altBuffer ? 0 : emulator.history.length - scrollOffset;
    const sel = getSelectionRange();

    for (let r = 0; r < rows; r += 1) {
      const line = visible[r];
      if (!line) continue;
      const topY = PAD_Y + r * cellHeight;
      const cells = line.cells;

      for (let c = 0; c < cols; c += 1) {
        const cell = cells[c] || BLANK_CELL;
        if (cell.width === 0 && cell.cont) continue;
        if (cell.bg != null || (cell.flags & FLAG_INVERSE)) {
          const span = cell.width === 2 ? 2 : 1;
          const style = cellStyle(cell, defaultFg, defaultBg);
          g.fillStyle = style.bg;
          g.fillRect(PAD_X + c * cellWidth, topY, span * cellWidth, cellHeight);
        }
        if (cell.width === 2) c += 1;
      }

      if (sel) {
        const lineIdx = baseIndex + r;
        if (lineIdx >= sel.startIdx && lineIdx <= sel.endIdx) {
          const from = lineIdx === sel.startIdx ? sel.start.col : 0;
          const to = lineIdx === sel.endIdx ? sel.end.col : cols - 1;
          if (to >= from) {
            const widthPx = (Math.min(cols - 1, to) - Math.max(0, from) + 1) * cellWidth;
            g.fillStyle = 'rgba(110, 168, 255, 0.36)';
            g.fillRect(PAD_X + Math.max(0, from) * cellWidth, topY, widthPx, cellHeight);
          }
        }
      }

      let c = 0;
      while (c < cols) {
        const cell = cells[c] || BLANK_CELL;
        if (cell.width === 0 && cell.cont) {
          c += 1;
          continue;
        }
        const span = cell.width === 2 ? 2 : 1;
        if (!cell.ch || cell.ch === ' ') {
          c += span;
          continue;
        }
        const style = cellStyle(cell, defaultFg, defaultBg);
        if (style.flags & FLAG_HIDDEN) {
          c += span;
          continue;
        }
        if (span === 2) {
          drawTextRun(cell.ch, PAD_X + c * cellWidth, topY, 2 * cellWidth, style);
          c += 2;
          continue;
        }
        let text = cell.ch;
        let j = c + 1;
        while (j < cols) {
          const next = cells[j] || BLANK_CELL;
          if (next.width !== 1) break;
          if (next.fg !== cell.fg || next.bg !== cell.bg || next.flags !== cell.flags) break;
          text += next.ch || ' ';
          j += 1;
        }
        drawTextRun(text, PAD_X + c * cellWidth, topY, (j - c) * cellWidth, style);
        c = j;
      }
    }

    const cursorInfo = emulator.getCursorInfo(scrollOffset);
    const showCursor =
      cursorInfo.visible &&
      overlay.hidden &&
      (!cursorInfo.blink || !focused || cursorPhase);
    if (showCursor) {
      const row = cursorInfo.row;
      const col = cursorInfo.col;
      if (row >= 0 && row < rows && col >= 0 && col < cols) {
        const line = visible[row];
        const cell = line?.cells[col] || BLANK_CELL;
        const span = cell.width === 2 ? 2 : 1;
        const x = PAD_X + col * cellWidth;
        const topY = PAD_Y + row * cellHeight;
        const cursorColor = defaultFg;
        if (cursorInfo.style === 'bar') {
          g.fillStyle = cursorColor;
          g.fillRect(x, topY + 1, Math.max(1.5, cellWidth * 0.16), cellHeight - 2);
        } else if (cursorInfo.style === 'underline') {
          g.fillStyle = cursorColor;
          g.fillRect(x, topY + cellHeight - 2.5, span * cellWidth, 2);
        } else {
          g.fillStyle = cursorColor;
          g.globalAlpha = focused ? 0.78 : 0.42;
          g.fillRect(x, topY + 1, span * cellWidth, cellHeight - 2);
          g.globalAlpha = 1;
          if (cell.ch && cell.ch !== ' ') {
            const style = cellStyle(cell, defaultFg, defaultBg);
            g.font = style.font;
            g.fillStyle = defaultBg;
            g.textBaseline = 'middle';
            g.textAlign = 'left';
            g.fillText(cell.ch, x, topY + cellHeight / 2 + 0.5);
          }
        }
        proxy.style.left = `${x}px`;
        proxy.style.top = `${topY}px`;
      }
    }

    updateScrollbar();
  }

  function getSelectionText() {
    const range = getSelectionRange();
    if (!range) return '';
    const lines = emulator.getAllLines();
    const pieces = [];
    for (let li = range.startIdx; li <= range.endIdx; li += 1) {
      const line = lines[li];
      if (!line) continue;
      const from = li === range.startIdx ? range.start.col : 0;
      const to = li === range.endIdx ? range.end.col : emulator.cols - 1;
      let text = '';
      for (let c = from; c <= to && c < emulator.cols; c += 1) {
        const cell = line.cells[c] || BLANK_CELL;
        if (cell.width === 0 && cell.cont) continue;
        text += cell.ch || ' ';
      }
      text = text.replace(/[ \t]+$/g, '');
      pieces.push(text);
      if (li < range.endIdx && !line.wrapped) pieces.push('\n');
    }
    return pieces.join('');
  }

  function fallbackCopy(text) {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.style.position = 'fixed';
    helper.style.left = '-9999px';
    helper.style.top = '0';
    helper.setAttribute('readonly', '');
    document.body.appendChild(helper);
    helper.select();
    try {
      document.execCommand('copy');
    } catch {
      /* ignore */
    }
    helper.remove();
  }

  async function copySelection() {
    const text = getSelectionText();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
    } catch {
      fallbackCopy(text);
    }
    focusProxy();
  }

  async function pasteClipboard() {
    try {
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text) sendPaste(text);
      }
    } catch {
      /* permission denied or unsupported */
    }
    focusProxy();
  }

  function cellAtEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left - PAD_X;
    const y = event.clientY - rect.top - PAD_Y;
    const col = Math.max(0, Math.min(cols - 1, Math.floor(x / cellWidth)));
    const vrow = Math.max(0, Math.min(rows - 1, Math.floor(y / cellHeight)));
    const visible = emulator.getVisibleLines(scrollOffset);
    const line = visible[vrow];
    if (!line) return null;
    let targetCol = col;
    const cell = line.cells[targetCol];
    if (cell && cell.width === 0 && cell.cont && targetCol > 0) targetCol -= 1;
    return { line, col: targetCol, vrow };
  }

  function sendMouseEvent(event, kind, button, cell) {
    if (!ready || !emulator.modes.mouseMode) return false;
    if (event?.shiftKey) return false;
    const mods = (event?.shiftKey ? 4 : 0) + (event?.altKey ? 8 : 0) + (event?.ctrlKey ? 16 : 0);
    let b = button;
    if (kind === 'motion') {
      if (emulator.modes.mouseMode === 1003) {
        b = button >= 0 ? button : 3;
      }
      b += 32;
    }
    b += mods;
    const col = Math.max(0, Math.min(cols - 1, cell.col)) + 1;
    const row = Math.max(0, Math.min(rows - 1, cell.vrow)) + 1;
    if (emulator.modes.mouseEncoding === 1006) {
      sendRaw(`\x1b[<${b};${col};${row}${kind === 'release' ? 'm' : 'M'}`);
    } else {
      const releaseButton = kind === 'release' ? 3 + mods : b;
      const cx = 32 + Math.min(223, col);
      const cy = 32 + Math.min(223, row);
      sendRaw(`\x1b[M${String.fromCharCode(32 + releaseButton)}${String.fromCharCode(cx)}${String.fromCharCode(cy)}`);
    }
    return true;
  }

  function handleWheel(event) {
    event.preventDefault();
    if (overlay.hidden === false) return;
    const delta = event.deltaY;
    if (!delta) return;
    if ((emulator.altBuffer || emulator.modes.mouseMode) && !event.shiftKey) {
      const cell = cellAtEvent(event);
      if (emulator.modes.mouseMode && ready) {
        if (cell) sendMouseEvent(event, 'wheel', delta > 0 ? 65 : 64, cell);
      } else if (emulator.altBuffer) {
        const arrow = delta > 0
          ? (emulator.modes.appCursor ? '\x1bOB' : '\x1b[B')
          : (emulator.modes.appCursor ? '\x1bOA' : '\x1b[A');
        const count = Math.min(5, Math.max(1, Math.round(Math.abs(delta) / 80)));
        sendRaw(arrow.repeat(count));
      }
      return;
    }
    const max = emulator.getMaxScrollback();
    if (max <= 0) return;
    const lines = Math.max(1, Math.round(Math.abs(delta) / (event.deltaMode === 1 ? 1 : 60)));
    const direction = delta > 0 ? -1 : 1;
    scrollOffset = Math.max(0, Math.min(max, scrollOffset + direction * lines));
    scheduleRender();
  }

  function handleSocketMessage(event) {
    if (typeof event.data === 'string') {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!message || typeof message !== 'object') return;
      if (message.type === 'ready') {
        ready = true;
        sessionExited = false;
        hideOverlay();
        if (focused) startBlink();
        scheduleRender();
        if (document.hasFocus()) focusProxy();
      } else if (message.type === 'exit') {
        sessionExited = true;
        ready = false;
        const code = message.code;
        const detail = code === 0 || code == null ? 'Shell 已退出。' : `Shell 已退出（退出码 ${code}）。`;
        showOverlay('会话已结束', detail, '重新启动');
      } else if (message.type === 'error') {
        ready = false;
        const text = String(message.message || '终端发生错误');
        if (text.includes('过期') || text.includes('登录') || text.includes('会话已结束')) {
          window.dispatchEvent(new CustomEvent('webde:unauthorized'));
        }
        showOverlay('终端连接错误', text, '重新连接');
      }
      return;
    }
    const handleBytes = (bytes) => {
      try {
        const text = decoder.decode(new Uint8Array(bytes), { stream: true });
        if (text) {
          emulator.feed(text);
          scheduleRender();
        }
      } catch {
        /* ignore malformed UTF-8 */
      }
    };
    if (event.data instanceof ArrayBuffer) {
      handleBytes(event.data);
    } else if (event.data && typeof event.data.arrayBuffer === 'function') {
      event.data.arrayBuffer().then(handleBytes).catch(() => {});
    }
  }

  function showOverlay(title, message, actionText) {
    overlayTitle.textContent = title;
    overlayMsg.textContent = message;
    overlayBtn.textContent = actionText || '重新连接';
    overlayBtn.hidden = !actionText;
    overlay.hidden = false;
    stopBlink();
    scheduleRender();
  }

  function hideOverlay() {
    overlay.hidden = true;
  }

  function resetTerminal() {
    emulator.reset();
    scrollOffset = 0;
    selection = null;
    drag = null;
    mouseDown = null;
    scrollDrag = null;
    ctx.setTitle('终端');
    scheduleRender();
  }

  function connect(resetSession = false) {
    if (destroyed) return;
    if (ws) {
      const old = ws;
      ws = null;
      old.onopen = null;
      old.onmessage = null;
      old.onclose = null;
      old.onerror = null;
      try {
        old.close();
      } catch {
        /* ignore */
      }
    }
    wsOpen = false;
    started = false;
    ready = false;
    sessionExited = false;
    stopBlink();
    if (resetSession) resetTerminal();
    hideOverlay();
    decoder = new TextDecoder('utf-8');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/api/terminal/ws`);
    ws = socket;
    socket.binaryType = 'arraybuffer';

    socket.onopen = () => {
      if (ws !== socket) return;
      wsOpen = true;
      started = true;
      sendControl({ type: 'start', cwd: initialCwd, cols, rows });
    };

    socket.onmessage = (event) => {
      if (ws !== socket) return;
      handleSocketMessage(event);
    };

    socket.onerror = () => {
      /* close event handles the failure state */
    };

    socket.onclose = (event) => {
      if (ws !== socket) return;
      ws = null;
      wsOpen = false;
      started = false;
      ready = false;
      if (destroyed) return;
      if (sessionExited) return;
      const code = event.code;
      if (code === 4401) {
        window.dispatchEvent(new CustomEvent('webde:unauthorized'));
        showOverlay('会话已结束', '登录会话已失效，请重新登录后重试。', '重新连接');
      } else if (code === 1008) {
        showOverlay('无法打开终端', '终端会话数量已达到上限，请关闭其他终端后重试。', '重新连接');
      } else if (code === 1000 && event.reason === 'Shell exited') {
        showOverlay('会话已结束', 'Shell 已退出。', '重新启动');
      } else {
        showOverlay('连接已断开', '终端连接已断开，请检查网络或重新连接。', '重新连接');
      }
    };
  }

  function handleKeydown(event) {
    if (event.isComposing || composing) return;
    const key = event.key;
    const ctrl = event.ctrlKey;
    const alt = event.altKey;
    const meta = event.metaKey;
    const shift = event.shiftKey;

    if (ctrl && shift && (key === 'c' || key === 'C')) {
      event.preventDefault();
      copySelection();
      return;
    }
    if (ctrl && shift && (key === 'v' || key === 'V')) {
      event.preventDefault();
      pasteClipboard();
      return;
    }
    if (meta) return;
    if (ctrl && alt) return;

    const appCursor = emulator.modes.appCursor;
    const modifier = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0);

    let sequence = null;
    if (key in FUNCTION_KEYS) {
      sequence = FUNCTION_KEYS[key];
    } else if (key === 'Enter') {
      sequence = '\r';
    } else if (key === 'Escape') {
      sequence = '\x1b';
    } else if (key === 'Tab') {
      sequence = shift ? '\x1b[Z' : '\t';
    } else if (key === 'Backspace') {
      sequence = ctrl ? '\x08' : alt ? '\x1b\x7f' : '\x7f';
    } else if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
      const final = { ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D' }[key];
      if (modifier > 1) sequence = `\x1b[1;${modifier}${final}`;
      else sequence = appCursor ? `\x1bO${final}` : `\x1b[${final}`;
    } else if (key === 'Home' || key === 'End') {
      const final = key === 'Home' ? 'H' : 'F';
      if (modifier > 1) sequence = `\x1b[1;${modifier}${final}`;
      else sequence = appCursor ? `\x1bO${final}` : `\x1b[${final}`;
    } else if (key === 'Insert' || key === 'Delete' || key === 'PageUp' || key === 'PageDown') {
      const number = { Insert: 2, Delete: 3, PageUp: 5, PageDown: 6 }[key];
      sequence = modifier > 1 ? `\x1b[${number};${modifier}~` : `\x1b[${number}~`;
    }

    if (sequence !== null) {
      event.preventDefault();
      sendUserInput(sequence);
      return;
    }

    if (ctrl) {
      let code = null;
      if (key === ' ' || key === '@') code = 0;
      else if (key === '[') code = 27;
      else if (key === '\\') code = 28;
      else if (key === ']') code = 29;
      else if (key === '^') code = 30;
      else if (key === '_' || key === '/') code = 31;
      else if (key === '?') code = 127;
      else if (key.length === 1) {
        const upper = key.toUpperCase();
        if (upper >= 'A' && upper <= 'Z') code = upper.charCodeAt(0) - 64;
      }
      if (code !== null) {
        event.preventDefault();
        sendUserInput(String.fromCharCode(code));
      }
      return;
    }

    if (alt && key.length === 1) {
      event.preventDefault();
      sendUserInput(`\x1b${key}`);
    }
  }

  function handleInput() {
    if (composing) return;
    const value = proxy.value;
    proxy.value = '';
    if (value) sendUserInput(value);
  }

  function handleCompositionStart() {
    composing = true;
  }

  function handleCompositionEnd(event) {
    composing = false;
    const data = event.data || proxy.value || '';
    proxy.value = '';
    if (data) sendUserInput(data);
  }

  function handlePaste(event) {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') || '';
    proxy.value = '';
    if (text) sendPaste(text);
  }

  proxy.addEventListener('keydown', handleKeydown);
  proxy.addEventListener('input', handleInput);
  proxy.addEventListener('compositionstart', handleCompositionStart);
  proxy.addEventListener('compositionend', handleCompositionEnd);
  proxy.addEventListener('paste', handlePaste);
  proxy.addEventListener('focus', () => {
    focused = true;
    if (ready && emulator.modes.focusReporting) sendRaw('\x1b[I');
    startBlink();
    scheduleRender();
  });
  proxy.addEventListener('blur', () => {
    focused = false;
    if (ready && emulator.modes.focusReporting) sendRaw('\x1b[O');
    stopBlink();
    scheduleRender();
  });

  addListener(window, 'resize', layout);
  addListener(window, 'webde:prefs-changed', () => {
    measureMetrics();
    layout();
  });

  addListener(canvas, 'pointerdown', (event) => {
    focusProxy();
    if (overlay.hidden === false) return;
    if (event.button > 2) return;
    const cell = cellAtEvent(event);
    if (!cell) return;
    const mouseButton = event.button === 1 ? 1 : event.button === 2 ? 2 : 0;
    if (emulator.modes.mouseMode && !event.shiftKey) {
      event.preventDefault();
      sendMouseEvent(event, 'press', mouseButton, cell);
      mouseDown = {
        button: mouseButton,
        cell,
        pointerId: event.pointerId,
        lastCell: cell,
      };
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      return;
    }
    if (event.button === 0) {
      event.preventDefault();
      if (event.shiftKey && selection) {
        selection.focus = { line: cell.line, col: cell.col };
        scheduleRender();
      } else {
        selection = null;
        drag = {
          anchor: cell,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
        };
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
        scheduleRender();
      }
    }
  });

  addListener(canvas, 'pointermove', (event) => {
    if (mouseDown && mouseDown.pointerId === event.pointerId) {
      const cell = cellAtEvent(event);
      if (!cell) return;
      const mode = emulator.modes.mouseMode;
      if (mode === 1002 || mode === 1003) {
        if (!mouseDown.lastCell || mouseDown.lastCell.line !== cell.line || mouseDown.lastCell.col !== cell.col) {
          sendMouseEvent(event, 'motion', mouseDown.button, cell);
          mouseDown.lastCell = cell;
        }
      }
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    const max = emulator.getMaxScrollback();
    if (event.clientY < rect.top + PAD_Y + 3 && scrollOffset < max && !emulator.altBuffer) {
      scrollOffset = Math.min(max, scrollOffset + 1);
      scheduleRender();
    } else if (event.clientY > rect.bottom - PAD_Y - 3 && scrollOffset > 0 && !emulator.altBuffer) {
      scrollOffset = Math.max(0, scrollOffset - 1);
      scheduleRender();
    }
    const cell = cellAtEvent(event);
    if (!cell) return;
    if (!drag.moved) {
      const dx = Math.abs(event.clientX - drag.startX);
      const dy = Math.abs(event.clientY - drag.startY);
      if (dx > 3 || dy > 3 || cell.line !== drag.anchor.line || cell.col !== drag.anchor.col) {
        drag.moved = true;
      }
    }
    if (drag.moved) {
      selection = {
        anchor: { line: drag.anchor.line, col: drag.anchor.col },
        focus: { line: cell.line, col: cell.col },
      };
      scheduleRender();
    }
  });

  function releasePointer(target, pointerId) {
    try {
      target.releasePointerCapture(pointerId);
    } catch {
      /* ignore */
    }
  }

  addListener(canvas, 'pointerup', (event) => {
    if (mouseDown && mouseDown.pointerId === event.pointerId) {
      const cell = cellAtEvent(event) || mouseDown.cell;
      sendMouseEvent(event, 'release', mouseDown.button, cell);
      mouseDown = null;
      releasePointer(canvas, event.pointerId);
      scheduleRender();
      return;
    }
    if (drag && drag.pointerId === event.pointerId) {
      drag = null;
      releasePointer(canvas, event.pointerId);
      scheduleRender();
    }
  });

  addListener(canvas, 'pointercancel', (event) => {
    if (mouseDown && mouseDown.pointerId === event.pointerId) mouseDown = null;
    if (drag && drag.pointerId === event.pointerId) drag = null;
    releasePointer(canvas, event.pointerId);
  });

  addListener(canvas, 'dblclick', (event) => {
    event.preventDefault();
    focusProxy();
    if (emulator.modes.mouseMode && !event.shiftKey) return;
    const hit = cellAtEvent(event);
    if (!hit) return;
    const cells = hit.line.cells;
    const wordAt = (col) => {
      const cell = cells[col] || BLANK_CELL;
      if (cell.width === 0 && cell.cont) return false;
      return isWordChar(cell.ch || ' ');
    };
    if (!wordAt(hit.col)) {
      selection = null;
      scheduleRender();
      return;
    }
    let start = hit.col;
    let end = hit.col;
    while (start > 0 && wordAt(start - 1)) start -= 1;
    while (end < cols - 1 && wordAt(end + 1)) end += 1;
    selection = {
      anchor: { line: hit.line, col: start },
      focus: { line: hit.line, col: end },
    };
    scheduleRender();
  });

  addListener(canvas, 'contextmenu', (event) => {
    event.preventDefault();
    if (selection) copySelection();
    else pasteClipboard();
    focusProxy();
  });

  addListener(stage, 'wheel', handleWheel, { passive: false });

  addListener(canvas, 'click', () => {
    focusProxy();
  });

  addListener(scrollbar, 'pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const max = emulator.getMaxScrollback();
    if (max <= 0) return;
    const rect = scrollbar.getBoundingClientRect();
    const thumbRect = thumb.getBoundingClientRect();
    const thumbH = thumbRect.height;
    const usable = Math.max(1, rect.height - thumbH);
    scrollbar.setPointerCapture(event.pointerId);
    if (event.target === thumb) {
      scrollDrag = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startOffset: scrollOffset,
        max,
        usable,
      };
    } else {
      const ratio = Math.max(0, Math.min(1, (event.clientY - rect.top - thumbH / 2) / usable));
      scrollOffset = Math.round((1 - ratio) * max);
      scrollDrag = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startOffset: scrollOffset,
        max,
        usable,
      };
      scheduleRender();
    }
  });

  addListener(scrollbar, 'pointermove', (event) => {
    if (!scrollDrag || scrollDrag.pointerId !== event.pointerId) return;
    const dy = event.clientY - scrollDrag.startY;
    const delta = -(dy / scrollDrag.usable) * scrollDrag.max;
    scrollOffset = Math.max(0, Math.min(scrollDrag.max, Math.round(scrollDrag.startOffset + delta)));
    scheduleRender();
  });

  const endScrollDrag = (event) => {
    if (!scrollDrag || scrollDrag.pointerId !== event.pointerId) return;
    scrollDrag = null;
    try {
      scrollbar.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };
  addListener(scrollbar, 'pointerup', endScrollDrag);
  addListener(scrollbar, 'pointercancel', endScrollDrag);

  addListener(chipsEl, 'click', (event) => {
    const chip = event.target.closest('.term-chip');
    if (!chip || overlay.hidden === false) return;
    sendUserInput(`${chip.dataset.cmd}\r`);
    focusProxy();
  });

  addListener(copyBtn, 'click', () => {
    copySelection();
  });
  addListener(pasteBtn, 'click', () => {
    pasteClipboard();
  });
  addListener(clearBtn, 'click', () => {
    sendUserInput('\x0c');
    focusProxy();
  });
  addListener(restartBtn, 'click', () => {
    connect(true);
    focusProxy();
  });
  addListener(overlayBtn, 'click', () => {
    connect(true);
  });

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => layout());
    resizeObserver.observe(stage);
  }

  ctx.onFocus(() => {
    focusProxy();
  });

  ctx.onClose(() => {
    destroyed = true;
    stopBlink();
    if (resizeObserver) resizeObserver.disconnect();
    for (const remove of listeners) remove();
    listeners.length = 0;
    if (ws) {
      const old = ws;
      ws = null;
      old.onopen = null;
      old.onmessage = null;
      old.onclose = null;
      old.onerror = null;
      try {
        old.close();
      } catch {
        /* ignore */
      }
    }
    if (scrollDrag) scrollDrag = null;
  });

  layout();
  connect();
  setTimeout(() => {
    if (!destroyed) focusProxy();
  }, 0);

  return () => {
    destroyed = true;
    stopBlink();
    if (resizeObserver) resizeObserver.disconnect();
    for (const remove of listeners) remove();
    listeners.length = 0;
    if (ws) {
      const old = ws;
      ws = null;
      old.onopen = null;
      old.onmessage = null;
      old.onclose = null;
      old.onerror = null;
      try {
        old.close();
      } catch {
        /* ignore */
      }
    }
  };
}

export default {
  id: 'terminal',
  name: '终端',
  description: '交互式 Shell 终端',
  icon: 'terminal',
  color: '#34A853',
  defaultSize: { width: 900, height: 560 },
  minSize: { width: 420, height: 280 },
  mount,
};
