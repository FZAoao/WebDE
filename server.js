import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { config } from './lib/config.js';
import {
  getSession,
  getSessionByToken,
  touchSessionByToken,
  login,
  logout,
  requireAuth,
  requireCsrf,
  sessionCookie,
  clearSessionCookie,
  csrfCookie,
  clearCsrfCookie,
  isSecureRequest,
} from './lib/auth.js';
import { HttpError, sendJson, sendError, readJsonBody, getClientIp, normalizeError } from './lib/http.js';
import { getSystemInfo, listProcesses, killProcess } from './lib/system.js';
import {
  listDir,
  readTextFile,
  writeTextFile,
  makeDir,
  renamePath,
  removePath,
  uploadFile,
  dirSize,
  prepareDownload,
  resolveSafe,
} from './lib/files.js';
import { runCommand } from './lib/exec.js';
import { acceptWebSocket } from './lib/ws.js';
import { createTerminalSession } from './lib/terminal.js';
import { prepareArchive, streamArchive } from './lib/archive.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.map', '.txt', '.svg']);

function buildSessionInfo(user, csrf) {
  return {
    authenticated: true,
    user,
    csrf,
    home: os.homedir(),
    root: config.root,
    platform: os.platform(),
    hostname: os.hostname(),
    version: config.version,
  };
}

function sessionPayload(req) {
  const session = getSession(req);
  if (!session) {
    return { authenticated: false, version: config.version };
  }
  return buildSessionInfo(session.user, session.csrf);
}

function sanitizeFileName(name) {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\\r\n]/g, '_');
  return fallback || 'download';
}

function serveDownload(req, res, url) {
  const filePath = url.searchParams.get('path') || '';
  const inline = url.searchParams.get('inline') === '1';
  const download = prepareDownload(filePath, inline);
  const asciiName = sanitizeFileName(download.name);
  const encodedName = encodeURIComponent(download.name);
  const disposition = `${download.inline ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`;
  const headers = {
    'Content-Type': download.contentType,
    'Content-Length': download.stat.size,
    'Content-Disposition': disposition,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(download.path);
  const cleanup = () => {
    if (!stream.destroyed) stream.destroy();
  };
  res.on('close', cleanup);
  stream.on('error', () => {
    if (!res.headersSent) sendError(res, 500, '读取文件失败');
    else res.destroy();
  });
  stream.pipe(res);
}

function pickEncoding(req, ext, size) {
  if (size < 1024 || !COMPRESSIBLE_EXTS.has(ext)) return null;
  const accept = String(req.headers['accept-encoding'] || '');
  if (accept.includes('br')) return 'br';
  if (accept.includes('gzip')) return 'gzip';
  return null;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  if (decoded.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (decoded === '/' || decoded === '') decoded = '/index.html';
  const target = path.resolve(config.publicDir, '.' + decoded);
  const publicRoot = config.publicDir + path.sep;
  if (target !== config.publicDir && !target.startsWith(publicRoot)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  if (stat.isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  const isVendor = decoded.startsWith('/vendor/');
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const lastModified = stat.mtime.toUTCString();
  const encoding = pickEncoding(req, ext, stat.size);

  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': isVendor ? 'public, max-age=86400' : 'no-cache',
    ETag: etag,
    'Last-Modified': lastModified,
    Vary: 'Accept-Encoding',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
  };

  const ifNoneMatch = req.headers['if-none-match'];
  if (ifNoneMatch && ifNoneMatch.split(',').some((tag) => tag.trim() === etag)) {
    res.writeHead(304, headers);
    res.end();
    return;
  }

  if (encoding) {
    headers['Content-Encoding'] = encoding;
  } else {
    headers['Content-Length'] = stat.size;
  }

  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(target);
  const compressor = encoding === 'br'
    ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
    : encoding === 'gzip'
      ? zlib.createGzip({ level: 6 })
      : null;

  const cleanup = () => {
    if (!stream.destroyed) stream.destroy();
    if (compressor && !compressor.destroyed) compressor.destroy();
  };
  res.on('close', cleanup);
  stream.on('error', () => {
    cleanup();
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    } else {
      res.destroy();
    }
  });
  if (compressor) {
    compressor.on('error', () => {
      cleanup();
      res.destroy();
    });
    stream.pipe(compressor).pipe(res);
  } else {
    stream.pipe(res);
  }
}

const terminalEntries = new Map();
let terminalSeq = 0;
const MAX_TERMINAL_SESSIONS = 24;
const MAX_TERMINALS_PER_SESSION = 8;

function rejectUpgrade(socket, status, reason) {
  const body = `${status} ${reason}\n`;
  const response =
    `HTTP/1.1 ${status} ${reason}\r\n` +
    'Connection: close\r\n' +
    'Content-Type: text/plain; charset=utf-8\r\n' +
    `Content-Length: ${Buffer.byteLength(body)}\r\n` +
    '\r\n' +
    body;
  try {
    socket.end(response);
  } catch {
    socket.destroy();
  }
}

function isAllowedUpgradeOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const hosts = [req.headers.host];
  if (config.trustProxy && req.headers['x-forwarded-host']) {
    hosts.push(req.headers['x-forwarded-host']);
  }
  return hosts.filter(Boolean).some((host) => String(host).split(',')[0].trim() === parsed.host);
}

function disposeTerminal(entry, { closeSocket = false, code = 1001, reason = '' } = {}) {
  if (!entry || entry.closed) return;
  entry.closed = true;
  if (entry.expiryTimer) {
    clearTimeout(entry.expiryTimer);
    entry.expiryTimer = null;
  }
  terminalEntries.delete(entry.id);
  if (entry.session) {
    const session = entry.session;
    entry.session = null;
    session.kill();
  }
  if (closeSocket && entry.conn && entry.conn.open) {
    entry.conn.close(code, reason);
  }
}

function closeTerminalsForToken(token, message = '会话已结束，终端连接已关闭') {
  for (const entry of [...terminalEntries.values()]) {
    if (entry.token !== token) continue;
    if (entry.conn.open) {
      entry.conn.sendText(JSON.stringify({ type: 'error', message }));
    }
    disposeTerminal(entry, { closeSocket: true, code: 4401, reason: 'Session ended' });
  }
}

function closeAllTerminals() {
  for (const entry of [...terminalEntries.values()]) {
    disposeTerminal(entry, { closeSocket: true, code: 1001, reason: 'Server shutting down' });
  }
}

function handleTerminalMessage(entry, raw) {
  if (entry.closed || typeof raw !== 'string' || raw.length > 64 * 1024) return;
  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    return;
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) return;

  if (message.type === 'start') {
    if (entry.started || entry.session) return;
    entry.started = true;
    let cwd = config.root;
    const requestedCwd = typeof message.cwd === 'string' && message.cwd ? message.cwd : config.root;
    try {
      const candidate = resolveSafe(requestedCwd);
      if (fs.statSync(candidate).isDirectory()) cwd = candidate;
    } catch {
      cwd = config.root;
    }

    const terminalSession = createTerminalSession({
      cwd,
      cols: message.cols,
      rows: message.rows,
      onData(chunk) {
        if (entry.closed || !entry.conn.open) return;
        const ok = entry.conn.sendBinary(chunk);
        if (!ok && entry.session && !entry.closed) {
          entry.session.pause();
          if (!entry.drainBound) {
            entry.drainBound = true;
            entry.conn.socket.once('drain', () => {
              entry.drainBound = false;
              if (!entry.closed && entry.session) entry.session.resume();
            });
          }
        }
      },
      onExit(code, signal) {
        if (entry.closed) return;
        entry.session = null;
        if (entry.conn.open) {
          entry.conn.sendText(JSON.stringify({ type: 'exit', code, signal }));
          entry.conn.close(1000, 'Shell exited');
        }
      },
      onError(error) {
        if (entry.closed) return;
        const text = error?.message || '终端进程启动失败';
        if (entry.conn.open) {
          entry.conn.sendText(JSON.stringify({ type: 'error', message: text }));
          entry.conn.close(1011, 'PTY error');
        }
      },
    });

    if (!terminalSession) {
      if (!entry.closed && entry.conn.open) {
        entry.conn.sendText(JSON.stringify({ type: 'error', message: '无法启动终端会话' }));
        entry.conn.close(1011, 'PTY failed');
      }
      return;
    }
    if (entry.closed || !entry.conn.open) {
      terminalSession.kill();
      return;
    }
    entry.session = terminalSession;
    entry.conn.sendText(
      JSON.stringify({
        type: 'ready',
        shell: terminalSession.shell,
        cwd,
        cols: terminalSession.cols,
        rows: terminalSession.rows,
      })
    );
    return;
  }

  if (message.type === 'input') {
    touchSessionByToken(entry.token);
    if (entry.session && typeof message.data === 'string' && message.data.length <= 1024 * 1024) {
      entry.session.write(message.data);
    }
    return;
  }

  if (message.type === 'resize') {
    if (entry.session) entry.session.resize(message.cols, message.rows);
    return;
  }

  if (message.type === 'ping') {
    touchSessionByToken(entry.token);
    if (entry.conn.open) entry.conn.sendText(JSON.stringify({ type: 'pong' }));
  }
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  if (pathname === '/api/session' && method === 'GET') {
    sendJson(res, 200, sessionPayload(req));
    return;
  }

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      version: config.version,
      uptime: Math.round(process.uptime()),
      timestamp: Date.now(),
    });
    return;
  }

  if (pathname === '/api/login' && method === 'POST') {
    const body = await readJsonBody(req, 16 * 1024);
    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const { token, csrf } = login(body.password, ip, userAgent);
    const secure = isSecureRequest(req);
    sendJson(res, 200, buildSessionInfo(config.user, csrf), {
      'Set-Cookie': [
        sessionCookie(req, token),
        csrfCookie(csrf, secure),
      ],
    });
    return;
  }

  if (pathname === '/api/logout' && method === 'POST') {
    requireCsrf(req);
    const session = getSession(req);
    if (session) closeTerminalsForToken(session.token, '已退出登录，终端连接已关闭');
    logout(req);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': [clearSessionCookie(req), clearCsrfCookie(req)] });
    return;
  }

  requireAuth(req);

  if (method === 'POST') {
    requireCsrf(req);
  }

  if (pathname === '/api/system' && method === 'GET') {
    sendJson(res, 200, await getSystemInfo());
    return;
  }

  if (pathname === '/api/processes' && method === 'GET') {
    const sort = url.searchParams.get('sort') || 'cpu';
    const limit = url.searchParams.get('limit') || 200;
    sendJson(res, 200, await listProcesses({ sort, limit }));
    return;
  }

  if (pathname === '/api/processes/kill' && method === 'POST') {
    const body = await readJsonBody(req, 16 * 1024);
    sendJson(res, 200, { ok: true, ...killProcess(body.pid, body.signal) });
    return;
  }

  if (pathname === '/api/exec' && method === 'POST') {
    const body = await readJsonBody(req, 64 * 1024);
    const result = await runCommand(body.command, body.cwd, body.timeout);
    sendJson(res, 200, result);
    return;
  }

  if (pathname === '/api/files' && method === 'GET') {
    sendJson(res, 200, listDir(url.searchParams.get('path') || ''));
    return;
  }

  if (pathname === '/api/file' && method === 'GET') {
    sendJson(res, 200, readTextFile(url.searchParams.get('path') || ''));
    return;
  }

  if (pathname === '/api/file' && method === 'POST') {
    const body = await readJsonBody(req, config.maxBodyBytes);
    sendJson(res, 200, { ok: true, ...writeTextFile(body.path, body.content) });
    return;
  }

  if (pathname === '/api/mkdir' && method === 'POST') {
    const body = await readJsonBody(req, 16 * 1024);
    sendJson(res, 200, { ok: true, ...makeDir(body.path) });
    return;
  }

  if (pathname === '/api/rename' && method === 'POST') {
    const body = await readJsonBody(req, 16 * 1024);
    sendJson(res, 200, { ok: true, ...renamePath(body.from, body.to) });
    return;
  }

  if (pathname === '/api/delete' && method === 'POST') {
    const body = await readJsonBody(req, 16 * 1024);
    sendJson(res, 200, { ok: true, ...removePath(body.path) });
    return;
  }

  if (pathname === '/api/upload' && method === 'POST') {
    const body = await readJsonBody(req, config.maxBodyBytes);
    sendJson(res, 200, { ok: true, ...uploadFile(body.path, body.name, body.data) });
    return;
  }

  if (pathname === '/api/download' && (method === 'GET' || method === 'HEAD')) {
    serveDownload(req, res, url);
    return;
  }

  if (pathname === '/api/du' && method === 'GET') {
    const target = url.searchParams.get('path') || '';
    if (!target) throw new HttpError(400, '缺少路径参数');
    sendJson(res, 200, await dirSize(target));
    return;
  }

  if (pathname === '/api/archive' && method === 'POST') {
    const body = await readJsonBody(req, 256 * 1024);
    const archive = prepareArchive(body);
    await streamArchive(res, archive);
    return;
  }

  throw new HttpError(404, '接口不存在');
}

const ACCESS_LOG = process.env.WEBDE_LOG_ACCESS === '1';

function logAccess(req, res, url, startedAt) {
  if (!ACCESS_LOG) return;
  const ip = req.socket?.remoteAddress || '-';
  res.on('finish', () => {
    const duration = Date.now() - startedAt;
    console.log(`[WebDE] ${req.method} ${url.pathname} ${res.statusCode} ${duration}ms ${ip}`);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendError(res, 400, '请求地址无效');
    return;
  }

  const startedAt = Date.now();
  logAccess(req, res, url, startedAt);

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url.pathname);
    }
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const normalized = normalizeError(error);
    if (normalized) {
      sendError(res, normalized.status, normalized.message);
      return;
    }
    console.error('[WebDE] 未处理的错误:', error);
    sendError(res, 500, '服务器内部错误');
  }
});

server.on('upgrade', (req, socket, head) => {
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    rejectUpgrade(socket, 400, 'Bad Request');
    return;
  }
  if (url.pathname !== '/api/terminal/ws') {
    rejectUpgrade(socket, 404, 'Not Found');
    return;
  }
  if (!isAllowedUpgradeOrigin(req)) {
    rejectUpgrade(socket, 403, 'Forbidden');
    return;
  }
  const session = getSession(req);
  if (!session) {
    rejectUpgrade(socket, 401, 'Unauthorized');
    return;
  }

  socket.on('error', () => {
    /* connection errors are handled by the websocket layer */
  });

  let entry = null;
  acceptWebSocket(req, socket, head, {
    onOpen(conn) {
      if (
        terminalEntries.size >= MAX_TERMINAL_SESSIONS ||
        [...terminalEntries.values()].filter((item) => item.token === session.token).length >=
          MAX_TERMINALS_PER_SESSION
      ) {
        conn.sendText(JSON.stringify({ type: 'error', message: '终端会话数量已达上限' }));
        conn.close(1008, 'Too many terminals');
        return;
      }
      entry = {
        id: ++terminalSeq,
        conn,
        token: session.token,
        session: null,
        started: false,
        closed: false,
        drainBound: false,
        expiryTimer: null,
      };
      terminalEntries.set(entry.id, entry);
      const scheduleExpiryCheck = () => {
        if (entry.closed) return;
        const current = getSessionByToken(entry.token);
        if (!current) {
          if (entry.conn.open) {
            entry.conn.sendText(JSON.stringify({ type: 'error', message: '会话已过期，请重新登录' }));
          }
          disposeTerminal(entry, { closeSocket: true, code: 4401, reason: 'Session expired' });
          return;
        }
        const remaining = Math.max(1000, Math.min(current.expiresAt - Date.now(), 24 * 60 * 60 * 1000));
        entry.expiryTimer = setTimeout(scheduleExpiryCheck, remaining);
        entry.expiryTimer.unref();
      };
      scheduleExpiryCheck();
    },
    onMessage(message, isBinary) {
      if (!entry || entry.closed || isBinary) return;
      handleTerminalMessage(entry, message);
    },
    onClose() {
      if (entry) disposeTerminal(entry);
    },
    onError(error) {
      if (entry?.closed) return;
      if (error?.code && error.code !== 'ECONNRESET') {
        console.error('[WebDE] 终端 WebSocket 错误:', error.message || error);
      }
    },
  });
});

server.on('clientError', (error, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[WebDE] 端口 ${config.port} 已被占用，请通过 PORT 或 WEBDE_PORT 指定其他端口。`);
    process.exit(1);
  }
  throw error;
});

server.listen(config.port, config.host, () => {
  const shownHost = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  console.log(`WebDE v${config.version} 已启动`);
  console.log(`  访问地址: http://${shownHost}:${config.port}`);
  console.log(`  监听地址: ${config.host}:${config.port}`);
  console.log(`  访问根目录: ${config.root}`);
  console.log(`  登录用户: ${config.user}`);
  if (config.password === 'admin') {
    console.log('  [提示] 当前使用默认密码 admin，请通过 WEBDE_PASSWORD 环境变量修改。');
  }
});

function shutdown() {
  closeAllTerminals();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
