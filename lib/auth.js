import crypto from 'node:crypto';
import { config } from './config.js';
import { HttpError, parseCookies } from './http.js';

const COOKIE_NAME = 'webde_session';
const sessions = new Map();
const failures = new Map();

const WINDOW_MS = 60 * 1000;
const MAX_FAILURES = 10;

const expectedHash = hashPassword(config.password);

function hashPassword(password) {
  return crypto.createHash('sha256').update(String(password), 'utf8').digest();
}

function safeEqual(password) {
  const actual = hashPassword(password);
  return crypto.timingSafeEqual(actual, expectedHash);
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

export function login(password, ip) {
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
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    user: config.user,
    createdAt: Date.now(),
    expiresAt: Date.now() + config.sessionTtlMs,
  });
  return token;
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
  return { token, ...session };
}

export function requireAuth(req) {
  const session = getSession(req);
  if (!session) throw new HttpError(401, '未登录或会话已过期');
  return session;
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

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
  pruneFailures(now);
}, 10 * 60 * 1000).unref();
