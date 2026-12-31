import { api } from '../api.js';
import {
  escapeHtml,
  normalizePath,
  joinPath,
  expandHome,
  prettyPath,
  isWithin,
  stripAnsi,
  errorMessage,
} from '../utils.js';

const QUICK_COMMANDS = [
  'uptime',
  'df -h',
  'free -h',
  'ls -la',
  'uname -a',
  'ps aux --sort=-%cpu | head -n 12',
];

function splitArgs(input) {
  const args = [];
  let current = '';
  let quote = null;
  let started = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quote) {
      if (char === quote) {
        quote = null;
      } else if (char === '\\' && quote === '"' && i + 1 < input.length) {
        current += input[++i];
      } else {
        current += char;
      }
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started || current) {
        args.push(current);
        current = '';
        started = false;
      }
    } else if (char === '\\' && i + 1 < input.length) {
      current += input[++i];
      started = true;
    } else {
      current += char;
      started = true;
    }
  }
  if (quote) return null;
  if (started || current) args.push(current);
  return args;
}

function mount(container, ctx) {
  const session = ctx.session || {};
  const user = session.user || 'root';
  const hostname = session.hostname || 'localhost';
  const root = session.root || '/';
  const home = session.home || root;

  let initialCwd = root;
  if (ctx.args?.cwd && isWithin(root, ctx.args.cwd)) initialCwd = normalizePath(ctx.args.cwd);
  else if (isWithin(root, home)) initialCwd = normalizePath(home);

  let cwd = initialCwd;
  let prevCwd = null;
  let busy = false;
  let destroyed = false;
  let currentAbort = null;
  const history = [];
  let historyPos = 0;

  container.innerHTML = `
    <div class="terminal-app">
      <div class="term-toolbar">
        <div class="term-chips">
          ${QUICK_COMMANDS.map((cmd) => `<button type="button" class="term-chip" data-cmd="${escapeHtml(cmd)}">${escapeHtml(cmd)}</button>`).join('')}
        </div>
        <button type="button" class="term-clear" title="清屏 (Ctrl+L)" aria-label="清屏">
          <span class="material-symbols-rounded" aria-hidden="true">delete_sweep</span>
          <span>清屏</span>
        </button>
      </div>
      <div class="term-output" role="log" aria-live="polite" tabindex="0">
        <div class="term-banner">
          <div class="term-banner-title">WebDE Terminal</div>
          <div class="term-banner-sub">欢迎使用服务器终端 · <span class="term-host"></span> · <span class="term-root"></span></div>
          <div class="term-banner-hint">Enter 执行命令 · ↑/↓ 浏览历史 · Ctrl+L 清屏 · 支持 cd 切换目录</div>
        </div>
      </div>
      <div class="term-input-row">
        <span class="term-prompt"></span>
        <input class="term-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="终端命令输入">
        <button type="button" class="term-run" title="执行命令">执行</button>
      </div>
    </div>
  `;

  const outputEl = container.querySelector('.term-output');
  const promptEl = container.querySelector('.term-prompt');
  const inputEl = container.querySelector('.term-input');
  const runBtn = container.querySelector('.term-run');
  const clearBtn = container.querySelector('.term-clear');
  const chipsEl = container.querySelector('.term-chips');

  container.querySelector('.term-host').textContent = hostname;
  container.querySelector('.term-root').textContent = root === '/' ? '根目录 /' : `根目录 ${root}`;

  function promptText() {
    return `${user}@${hostname}:${prettyPath(cwd, home)}$`;
  }

  function updatePrompt() {
    promptEl.textContent = promptText();
  }

  function scrollToBottom() {
    outputEl.scrollTop = outputEl.scrollHeight;
  }

  function trimOutput() {
    while (outputEl.childElementCount > 400) {
      outputEl.firstElementChild?.remove();
    }
  }

  function appendEcho(prompt, command) {
    const line = document.createElement('div');
    line.className = 'term-echo';
    const promptSpan = document.createElement('span');
    promptSpan.className = 'term-echo-prompt';
    promptSpan.textContent = `${prompt} `;
    const cmdSpan = document.createElement('span');
    cmdSpan.className = 'term-echo-cmd';
    cmdSpan.textContent = command;
    line.append(promptSpan, cmdSpan);
    outputEl.appendChild(line);
    trimOutput();
    scrollToBottom();
    return line;
  }

  function appendOutput(text, variant = '') {
    const pre = document.createElement('pre');
    pre.className = `term-text${variant ? ` term-${variant}` : ''}`;
    pre.textContent = text;
    outputEl.appendChild(pre);
    trimOutput();
    scrollToBottom();
    return pre;
  }

  function setBusy(nextBusy) {
    busy = nextBusy;
    inputEl.disabled = nextBusy;
    runBtn.disabled = nextBusy;
    runBtn.textContent = nextBusy ? '执行中' : '执行';
    container.querySelector('.terminal-app')?.classList.toggle('is-busy', nextBusy);
  }

  function pushHistory(command) {
    if (history[history.length - 1] !== command) history.push(command);
    historyPos = history.length;
  }

  function clearOutput() {
    outputEl.innerHTML = '';
  }

  async function handleCd(argsPart) {
    let target;
    if (!argsPart) {
      target = isWithin(root, home) ? home : root;
    } else {
      const tokens = splitArgs(argsPart);
      if (tokens === null) {
        appendOutput('cd: 引号未闭合', 'error');
        return;
      }
      if (tokens.length === 0) {
        target = isWithin(root, home) ? home : root;
      } else if (tokens.length > 1) {
        appendOutput('cd: 参数过多', 'error');
        return;
      } else if (tokens[0] === '-') {
        if (!prevCwd) {
          appendOutput('cd: 没有上一个目录', 'error');
          return;
        }
        target = prevCwd;
      } else {
        const raw = expandHome(tokens[0], home);
        target = raw.startsWith('/') ? normalizePath(raw) : joinPath(cwd, raw);
      }
    }

    if (!isWithin(root, target)) {
      appendOutput('cd: 路径超出面板允许访问的根目录', 'error');
      return;
    }
    try {
      const data = await api.list(target);
      if (destroyed) return;
      prevCwd = cwd;
      cwd = data.path;
      updatePrompt();
    } catch (error) {
      appendOutput(`cd: ${errorMessage(error, '无法进入目录')}`, 'error');
    }
  }

  async function execute(raw) {
    if (busy) return;
    const command = String(raw ?? '').trim();
    const prompt = promptText();
    appendEcho(prompt, command);
    if (!command) return;

    pushHistory(command);

    if (command === 'clear' || command === 'cls') {
      clearOutput();
      return;
    }

    if (command === 'exit' || command === 'logout') {
      appendOutput('这是 WebDE 面板终端，请使用右上角用户菜单退出登录。', 'meta');
      return;
    }

    if (command === 'cd' || command.startsWith('cd ')) {
      setBusy(true);
      try {
        await handleCd(command.slice(2).trim());
      } finally {
        if (!destroyed) {
          setBusy(false);
          inputEl.focus();
        }
      }
      return;
    }

    setBusy(true);
    const placeholder = appendOutput('执行中...', 'pending');
    const controller = new AbortController();
    currentAbort = controller;

    try {
      const result = await api.exec(command, cwd, { signal: controller.signal });
      placeholder.remove();
      if (destroyed) return;
      const stdout = stripAnsi(result.stdout || '').replace(/\n$/, '');
      const stderr = stripAnsi(result.stderr || '').replace(/\n$/, '');
      if (stdout) appendOutput(stdout, 'stdout');
      if (stderr) appendOutput(stderr, 'stderr');
      if (result.timedOut) {
        appendOutput(`命令执行超时，已被终止（耗时 ${Math.round(result.durationMs || 0)} ms）`, 'error');
      } else if (result.code !== 0 && (stdout || stderr)) {
        appendOutput(`[退出码 ${result.code ?? '?'}${result.signal ? `，信号 ${result.signal}` : ''}]`, 'meta');
      } else if (result.signal) {
        appendOutput(`[进程被信号 ${result.signal} 终止]`, 'meta');
      }
      if (result.truncated) appendOutput('[输出内容过多，已截断]', 'meta');
    } catch (error) {
      placeholder.remove();
      if (error?.name === 'AbortError') {
        appendOutput('已取消等待（服务端进程可能仍在运行）', 'meta');
      } else if (!destroyed) {
        appendOutput(errorMessage(error, '命令执行失败'), 'error');
      }
    } finally {
      if (currentAbort === controller) currentAbort = null;
      if (!destroyed) {
        setBusy(false);
        inputEl.focus();
        scrollToBottom();
      }
    }
  }

  inputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (busy) return;
      const value = inputEl.value;
      inputEl.value = '';
      execute(value);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (busy || history.length === 0) return;
      historyPos = Math.max(0, historyPos - 1);
      inputEl.value = history[historyPos] || '';
      requestAnimationFrame(() => inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length));
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (busy) return;
      if (historyPos < history.length - 1) {
        historyPos += 1;
        inputEl.value = history[historyPos] || '';
      } else {
        historyPos = history.length;
        inputEl.value = '';
      }
    } else if (event.key === 'l' && event.ctrlKey) {
      event.preventDefault();
      clearOutput();
    } else if (event.key === 'c' && event.ctrlKey) {
      if (inputEl.selectionStart === inputEl.selectionEnd) {
        event.preventDefault();
        inputEl.value = '';
      }
    }
  });

  runBtn.addEventListener('click', () => {
    if (busy) return;
    const value = inputEl.value;
    inputEl.value = '';
    execute(value);
    inputEl.focus();
  });

  clearBtn.addEventListener('click', () => {
    clearOutput();
    inputEl.focus();
  });

  chipsEl.addEventListener('click', (event) => {
    const chip = event.target.closest('.term-chip');
    if (!chip || busy) return;
    execute(chip.dataset.cmd);
    inputEl.focus();
  });

  outputEl.addEventListener('click', () => {
    inputEl.focus();
  });

  ctx.onFocus(() => {
    setTimeout(() => inputEl.focus({ preventScroll: true }), 0);
  });

  ctx.onClose(() => {
    destroyed = true;
    currentAbort?.abort();
  });

  updatePrompt();
  setTimeout(() => inputEl.focus({ preventScroll: true }), 0);

  return () => {
    destroyed = true;
    currentAbort?.abort();
  };
}

export default {
  id: 'terminal',
  name: '终端',
  description: '在服务器上执行 Shell 命令',
  icon: 'terminal',
  color: '#34A853',
  defaultSize: { width: 820, height: 520 },
  minSize: { width: 420, height: 260 },
  mount,
};
