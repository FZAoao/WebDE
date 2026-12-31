import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function toPositiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function resolveRoot(input) {
  const target = path.resolve(input || '/');
  try {
    return fs.realpathSync(target);
  } catch {
    return target;
  }
}

export const config = {
  version: '1.0.0',
  host: process.env.WEBDE_HOST || '0.0.0.0',
  port: toPositiveInt(process.env.PORT || process.env.WEBDE_PORT, 8080),
  password: process.env.WEBDE_PASSWORD || 'admin',
  user: process.env.WEBDE_USER || os.userInfo().username || 'root',
  root: resolveRoot(process.env.WEBDE_ROOT || '/'),
  publicDir: path.join(projectRoot, 'public'),
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  commandTimeoutMs: toPositiveInt(process.env.WEBDE_EXEC_TIMEOUT_MS, 15000),
  maxReadBytes: 2 * 1024 * 1024,
  maxWriteBytes: 10 * 1024 * 1024,
  maxUploadBytes: 25 * 1024 * 1024,
  maxOutputBytes: 512 * 1024,
  maxBodyBytes: 32 * 1024 * 1024,
};
