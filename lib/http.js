import { config } from './config.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function sendJson(res, status, payload, headers = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

export function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

export function parseCookies(req) {
  const header = req.headers.cookie;
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

export function readJsonBody(req, limit) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let size = 0;
    const chunks = [];

    const fail = (error) => {
      if (settled) return;
      settled = true;
      req.resume();
      reject(error);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        fail(new HttpError(413, '请求内容过大'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new HttpError(400, '无效的 JSON 请求'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, '无效的 JSON 请求'));
      }
    });

    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

export function getClientIp(req) {
  if (config.trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) {
      return forwarded.split(',')[0].trim() || 'unknown';
    }
    const realIp = req.headers['x-real-ip'];
    if (realIp) return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function normalizeError(error) {
  if (error instanceof HttpError) {
    return { status: error.status, message: error.message };
  }
  const code = error?.code;
  if (code === 'ENOENT') return { status: 404, message: '文件或目录不存在' };
  if (code === 'EACCES' || code === 'EPERM') return { status: 403, message: '权限不足，无法访问' };
  if (code === 'EEXIST') return { status: 409, message: '目标已存在' };
  if (code === 'ENOTDIR') return { status: 400, message: '路径不是目录' };
  if (code === 'EISDIR') return { status: 400, message: '路径是一个目录' };
  if (code === 'ENOTEMPTY') return { status: 409, message: '目录不为空' };
  if (code === 'ENOSPC') return { status: 507, message: '磁盘空间不足' };
  if (code === 'EROFS') return { status: 403, message: '文件系统为只读' };
  if (code === 'EMFILE' || code === 'ENFILE') return { status: 503, message: '服务端打开的文件过多' };
  return null;
}
