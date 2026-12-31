import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './lib/config.js';
import { getSession, login, logout, requireAuth, requireCsrf, sessionCookie, clearSessionCookie, csrfCookie, clearCsrfCookie } from './lib/auth.js';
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
  prepareDownload,
} from './lib/files.js';
import { runCommand } from './lib/exec.js';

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

function sessionPayload(req) {
  const session = getSession(req);
  if (!session) {
    return { authenticated: false, version: config.version };
  }
  return {
    authenticated: true,
    user: session.user,
    home: os.homedir(),
    root: config.root,
    platform: os.platform(),
    hostname: os.hostname(),
    version: config.version,
    layui: '2.14.0',
  };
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
  stream.on('error', () => {
    if (!res.headersSent) sendError(res, 500, '读取文件失败');
    else res.destroy();
  });
  stream.pipe(res);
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
  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isVendor ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(target);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  if (pathname === '/api/session' && method === 'GET') {
    sendJson(res, 200, sessionPayload(req));
    return;
  }

  if (pathname === '/api/login' && method === 'POST') {
    const body = await readJsonBody(req, 16 * 1024);
    const ip = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const { token, csrf } = login(body.password, ip, userAgent);
    const secure = req.socket?.encrypted || req.headers['x-forwarded-proto'] === 'https';
    sendJson(res, 200, {
      authenticated: true,
      user: config.user,
      csrf,
    }, {
      'Set-Cookie': [
        sessionCookie(req, token),
        csrfCookie(csrf, secure),
      ],
    });
    return;
  }

  if (pathname === '/api/logout' && method === 'POST') {
    requireCsrf(req);
    logout(req);
    const secure = req.socket?.encrypted || req.headers['x-forwarded-proto'] === 'https';
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': [clearSessionCookie(), clearCsrfCookie()] });
    return;
  }

  requireAuth(req);

  if (method === 'POST') {
    requireCsrf(req);
  }

  if (pathname === '/api/system' && method === 'GET') {
    sendJson(res, 200, getSystemInfo());
    return;
  }

  if (pathname === '/api/processes' && method === 'GET') {
    const sort = url.searchParams.get('sort') || 'cpu';
    const limit = url.searchParams.get('limit') || 200;
    sendJson(res, 200, listProcesses({ sort, limit }));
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

  throw new HttpError(404, '接口不存在');
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendError(res, 400, '请求地址无效');
    return;
  }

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
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
