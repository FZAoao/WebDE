import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { config } from './config.js';
import { HttpError } from './http.js';
import { resolveSafe } from './files.js';

const ALLOWED_COMMANDS = new Set([
  'ls',
  'pwd',
  'whoami',
  'date',
  'df',
  'du',
  'free',
  'ps',
  'uname',
  'uptime',
  'id',
  'hostname',
]);

const FORBIDDEN_ARG_CHARS = /[\0|&;`$<>(){}[\]]/;

function isSafeArg(arg) {
  if (arg.includes('/')) return false;
  if (FORBIDDEN_ARG_CHARS.test(arg)) return false;
  return true;
}

export function runCommand(command, cwdInput, timeoutInput) {
  if (typeof command !== 'string') throw new HttpError(400, '命令无效');
  const trimmed = command.trim();
  if (!trimmed) throw new HttpError(400, '请输入命令');
  if (trimmed.length > 4000) throw new HttpError(413, '命令过长');

  const parts = trimmed.split(/\s+/);
  const cmdName = parts[0];
  const args = parts.slice(1);
  if (!ALLOWED_COMMANDS.has(cmdName)) {
    throw new HttpError(403, `不允许执行命令：${cmdName}`);
  }
  for (const arg of args) {
    if (!isSafeArg(arg)) {
      throw new HttpError(400, `命令参数包含非法字符：${arg}`);
    }
  }

  const cwd = resolveSafe(cwdInput || config.root);
  let cwdStat;
  try {
    cwdStat = fs.statSync(cwd);
  } catch {
    throw new HttpError(404, '工作目录不存在');
  }
  if (!cwdStat.isDirectory()) throw new HttpError(400, '工作目录不是目录');

  const requestedTimeout = Number(timeoutInput) || config.commandTimeoutMs;
  const timeoutMs = Math.min(Math.max(requestedTimeout, 1000), 60000);

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmdName, args, {
        cwd,
        env: {
          TERM: 'dumb',
          NO_COLOR: '1',
          CLICOLOR: '0',
          PAGER: 'cat',
          GIT_PAGER: 'cat',
          SYSTEMD_PAGER: 'cat',
          PATH: '/usr/bin:/bin',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
    } catch (error) {
      reject(new HttpError(500, `无法启动命令：${error.message}`));
      return;
    }

    const outChunks = [];
    const errChunks = [];
    let outBytes = 0;
    let errBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;
    const startedAt = Date.now();

    const append = (chunks, chunk, isStdout) => {
      if (isStdout) {
        if (outBytes >= config.maxOutputBytes) {
          truncated = true;
          return;
        }
        const remain = config.maxOutputBytes - outBytes;
        if (chunk.length > remain) {
          chunks.push(chunk.subarray(0, remain));
          outBytes += remain;
          truncated = true;
        } else {
          chunks.push(chunk);
          outBytes += chunk.length;
        }
      } else {
        if (errBytes >= config.maxOutputBytes) {
          truncated = true;
          return;
        }
        const remain = config.maxOutputBytes - errBytes;
        if (chunk.length > remain) {
          chunks.push(chunk.subarray(0, remain));
          errBytes += remain;
          truncated = true;
        } else {
          chunks.push(chunk);
          errBytes += chunk.length;
        }
      }
    };

    const killTree = () => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, timeoutMs);

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        code: payload.code,
        signal: payload.signal,
        timedOut,
        truncated,
        cwd,
        durationMs: Date.now() - startedAt,
      });
    };

    child.stdout.on('data', (chunk) => append(outChunks, chunk, true));
    child.stderr.on('data', (chunk) => append(errChunks, chunk, false));
    child.on('error', (error) => {
      errChunks.push(Buffer.from(`无法执行命令：${error.message}\n`));
      finish({ code: -1, signal: null });
    });
    child.on('close', (code, signal) => finish({ code, signal }));
  });
}
