import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bridgePath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pty_bridge.py');

let pythonAvailable = null;
function hasPythonPty() {
  if (pythonAvailable !== null) return pythonAvailable;
  const candidates = [process.env.WEBDE_PYTHON, 'python3', '/usr/bin/python3', '/usr/local/bin/python3'].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const result = spawnSync(candidate, ['-c', 'import pty, fcntl, termios, select'], {
        stdio: 'ignore',
        timeout: 3000,
      });
      if (result.status === 0) {
        pythonAvailable = candidate;
        return candidate;
      }
    } catch {
      /* try next */
    }
  }
  pythonAvailable = false;
  return false;
}

function resolveShell() {
  const candidates = [process.env.WEBDE_SHELL, process.env.SHELL, '/bin/bash', '/bin/sh'].filter(Boolean);
  for (const candidate of candidates) {
    if (!candidate.startsWith('/')) continue;
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      /* try next */
    }
  }
  return '/bin/sh';
}

function clampCols(cols) {
  const value = Number.parseInt(cols, 10);
  if (!Number.isFinite(value)) return 80;
  return Math.min(Math.max(value, 20), 500);
}

function clampRows(rows) {
  const value = Number.parseInt(rows, 10);
  if (!Number.isFinite(value)) return 24;
  return Math.min(Math.max(value, 5), 300);
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

export function createTerminalSession({ cwd, cols, rows, onData, onExit, onError }) {
  const safeCols = clampCols(cols);
  const safeRows = clampRows(rows);
  const shell = resolveShell();
  const python = hasPythonPty();
  let child;
  let exited = false;
  let killed = false;
  let killTimer = null;
  let hardKillTimer = null;
  let started = false;

  const finish = (code, signal) => {
    if (exited) return;
    exited = true;
    if (killTimer) clearTimeout(killTimer);
    if (hardKillTimer) clearTimeout(hardKillTimer);
    if (typeof onExit === 'function') onExit(code, signal);
  };

  try {
    if (python) {
      child = spawn(python, [bridgePath, shell, cwd, String(safeCols), String(safeRows)], {
        cwd,
        env: {
          ...process.env,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          SHELL: shell,
          WEBDE_TERMINAL: '1',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } else {
      const scriptBin = ['/usr/bin/script', '/bin/script'].find((candidate) => fs.existsSync(candidate));
      if (!scriptBin) {
        const error = new Error('系统缺少 python3 或 script，无法启动伪终端');
        if (typeof onError === 'function') onError(error);
        return null;
      }
      child = spawn(scriptBin, ['-qfc', `${shellQuote(shell)} -i`, '/dev/null'], {
        cwd,
        env: {
          ...process.env,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          SHELL: shell,
          WEBDE_TERMINAL: '1',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }
  } catch (error) {
    if (typeof onError === 'function') onError(error);
    return null;
  }

  started = true;

  child.stdout.on('data', (chunk) => {
    if (typeof onData === 'function') onData(chunk);
  });
  child.stderr.on('data', (chunk) => {
    if (typeof onData === 'function') onData(chunk);
  });
  child.stdin.on('error', () => {
    /* ignore EPIPE when the shell exits */
  });

  child.on('error', (error) => {
    if (typeof onError === 'function') onError(error);
    finish(-1, null);
  });

  child.on('close', (code, signal) => {
    finish(code, signal);
  });

  function send(message) {
    if (!child || exited || !child.stdin.writable) return false;
    try {
      return child.stdin.write(`${JSON.stringify(message)}\n`);
    } catch {
      return false;
    }
  }

  return {
    shell,
    cols: safeCols,
    rows: safeRows,
    get pid() {
      return child?.pid;
    },
    write(data) {
      if (!started || exited) return false;
      const text = String(data ?? '');
      if (!text) return true;
      if (python) return send({ type: 'input', data: text });
      if (!child.stdin.writable) return false;
      try {
        return child.stdin.write(text);
      } catch {
        return false;
      }
    },
    resize(nextCols, nextRows) {
      if (!started || exited) return;
      const c = clampCols(nextCols);
      const r = clampRows(nextRows);
      if (python) send({ type: 'resize', cols: c, rows: r });
    },
    pause() {
      if (child?.stdout) child.stdout.pause();
    },
    resume() {
      if (child?.stdout) child.stdout.resume();
    },
    kill() {
      if (!child || exited || killed) return;
      killed = true;
      if (python) {
        send({ type: 'signal', signal: 'SIGHUP' });
      }
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }, 1200);
      killTimer.unref();
      hardKillTimer = setTimeout(() => {
        if (!child.killed) {
          try {
            child.kill('SIGKILL');
          } catch {
            /* ignore */
          }
        }
      }, 2000);
      hardKillTimer.unref();
    },
  };
}
