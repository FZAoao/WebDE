import crypto from 'node:crypto';
import { config } from './config.js';
import { HttpError, parseCookies } from './http.js';

const COOKIE_NAME = 'webde_session';
const CSRF_COOKIE_NAME = 'webde_csrf';
const sessions = new Map();
const failures = new Map();

const WINDOW_MS = 60 * 1000;
const MAX_FAILURES = 10;
const SALT = Buffer.from(config.passwordSalt, 'hex');
const KEY_LEN = 64;

function hashPassword(password) {
  return crypto.scryptSync(String(password), SALT, KEY_LEN);
}

const expectedHash = hashPassword(config.password);

function safeEqual(password) {
  const actual = hashPassword(password);
  return crypto.timingSafeEqual(actual, expectedHash);
}

function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function pruneFailures(now) {
  for (const [ip, record] of failures) {
    if (record.resetAt <= now) failures.delete(ip);
  }
}

function assertNotRateLimited(ip) {
  const now = Date.now();
  pruneFailures(now);
  const record = failures.get(ip);
  if (record && record.resetAt > now && record.count >= MAX_FAILURES) {
    const wait = Math.ceil((record.resetAt - now) / 1000);
    throw new HttpError(429, `尝试次数过多，请在 ${wait} 秒后重试`);
  }
}

function recordFailure(ip) {
  const now = Date.now();
  const record = failures.get(ip);
  if (!record || record.resetAt <= now) {
    failures.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  record.count += 1;
}

function revokeUserSessions(user) {
  for (const [token, session] of sessions) {
    if (session.user === user) sessions.delete(token);
  }
}

export function login(password, ip, userAgent) {
  assertNotRateLimited(ip);
  if (typeof password !== 'string' || password.length === 0) {
    recordFailure(ip);
    throw new HttpError(400, '请输入密码');
  }
  if (!safeEqual(password)) {
    recordFailure(ip);
    throw new HttpError(401, '密码错误');
  }
  failures.delete(ip);
  revokeUserSessions(config.user);
  const token = crypto.randomBytes(32).toString('hex');
  const csrf = generateCsrfToken();
  sessions.set(token, {
    user: config.user,
    ip,
    userAgent,
    csrf,
    createdAt: Date.now(),
    expiresAt: Date.now() + config.sessionTtlMs,
  });
  return { token, csrf };
}

export function getSession(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  const ip = req.socket?.remoteAddress || 'unknown';
  const ua = req.headers['user-agent'] || '';
  if (session.ip && session.ip !== ip) {
    sessions.delete(token);
    return null;
  }
  if (session.userAgent && session.userAgent !== ua) {
    sessions.delete(token);
    return null;
  }
  return { token, ...session };
}

export function requireAuth(req) {
  const session = getSession(req);
  if (!session) throw new HttpError(401, '未登录或会话已过期');
  return session;
}

export function requireCsrf(req, bodyCsrf) {
  const session = getSession(req);
  if (!session) throw new HttpError(401, '未登录或会话已过期');
  const headerCsrf = req.headers['x-csrf-token'];
  const provided = bodyCsrf || headerCsrf || '';
  if (!provided || !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(session.csrf || ''))) {
    throw new HttpError(403, 'CSRF 校验失败');
  }
}

export function logout(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (token) sessions.delete(token);
}

export function sessionCookie(req, token) {
  const secure = req.socket?.encrypted || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = Math.floor(config.sessionTtlMs / 1000);
  return `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function csrfCookie(csrf, secure) {
  return `${CSRF_COOKIE_NAME}=${csrf}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(config.sessionTtlMs / 1000)}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

export function clearCsrfCookie() {
  return `${CSRF_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
  pruneFailures(now);
}, 10 * 60 * 1000).unref();
