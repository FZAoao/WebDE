import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { HttpError } from './http.js';

export function isWithinRoot(target) {
  const root = config.root;
  if (root === path.sep) return target.startsWith(path.sep);
  return target === root || target.startsWith(root + path.sep);
}

function assertRealWithinRoot(target) {
  let probe = target;
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  let real;
  try {
    real = fs.realpathSync(probe);
  } catch {
    real = probe;
  }
  if (!isWithinRoot(real)) {
    throw new HttpError(403, '路径超出面板允许访问的根目录');
  }
}

export function resolveSafe(input, { allowMissing = false } = {}) {
  if (input === undefined || input === null || input === '') return config.root;
  if (typeof input !== 'string') throw new HttpError(400, '路径无效');
  if (input.includes('\0')) throw new HttpError(400, '路径无效');
  if (input.length > 4096) throw new HttpError(400, '路径过长');

  const target = path.resolve(config.root, input);
  if (!isWithinRoot(target)) {
    throw new HttpError(403, '路径超出面板允许访问的根目录');
  }

  let exists = true;
  try {
    fs.lstatSync(target);
  } catch (error) {
    if (error.code === 'ENOENT') exists = false;
    else throw error;
  }

  if (exists) {
    assertRealWithinRoot(target);
    return target;
  }
  if (!allowMissing) throw new HttpError(404, '文件或目录不存在');
  assertRealWithinRoot(target);
  return target;
}

function toModeString(mode) {
  return (mode & 0o7777).toString(8).padStart(4, '0');
}

function describeEntry(dir, name) {
  const fullPath = path.join(dir, name);
  let lstat;
  try {
    lstat = fs.lstatSync(fullPath);
  } catch {
    return null;
  }

  const isSymlink = lstat.isSymbolicLink();
  let targetStat = lstat;
  let broken = false;
  if (isSymlink) {
    try {
      targetStat = fs.statSync(fullPath);
    } catch {
      broken = true;
    }
  }

  return {
    name,
    path: fullPath,
    isDir: targetStat.isDirectory(),
    isFile: targetStat.isFile(),
    isSymlink,
    broken,
    size: targetStat.size,
    mtimeMs: targetStat.mtimeMs,
    mode: toModeString(targetStat.mode),
  };
}

export function listDir(input) {
  const target = resolveSafe(input);
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) throw new HttpError(400, '目标不是目录');
  const names = fs.readdirSync(target);
  const entries = [];
  for (const name of names) {
    const entry = describeEntry(target, name);
    if (entry) entries.push(entry);
  }
  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
  });
  const parent = target === config.root || target === path.dirname(target) ? null : path.dirname(target);
  return { path: target, parent, entries };
}

export function readTextFile(input) {
  const target = resolveSafe(input);
  if (target === config.root) throw new HttpError(400, '目标是一个目录');
  const stat = fs.statSync(target);
  if (stat.isDirectory()) throw new HttpError(400, '目标是一个目录');
  if (!stat.isFile()) throw new HttpError(400, '只能打开普通文件');
  if (stat.size > config.maxReadBytes) {
    throw new HttpError(413, `文件过大（${(stat.size / 1024 / 1024).toFixed(1)} MB），请下载后查看`);
  }
  const buffer = fs.readFileSync(target);
  if (buffer.includes(0)) throw new HttpError(415, '这是一个二进制文件，无法以文本方式打开');
  let content;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new HttpError(415, '文件不是有效的 UTF-8 文本，无法以文本方式打开');
  }
  return {
    path: target,
    content,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    mode: toModeString(stat.mode),
  };
}

export function writeTextFile(input, content) {
  if (typeof content !== 'string') throw new HttpError(400, '文件内容无效');
  if (Buffer.byteLength(content, 'utf8') > config.maxWriteBytes) {
    throw new HttpError(413, '文件内容过大（最大 10 MB）');
  }
  const target = resolveSafe(input, { allowMissing: true });
  if (target === config.root) throw new HttpError(400, '不能写入根目录');
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    throw new HttpError(400, '目标是一个目录');
  }
  const parent = path.dirname(target);
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
    throw new HttpError(404, '目标目录不存在');
  }
  fs.writeFileSync(target, content, { encoding: 'utf8', mode: 0o644 });
  const stat = fs.statSync(target);
  return { path: target, size: stat.size, mtimeMs: stat.mtimeMs, mode: toModeString(stat.mode) };
}

export function makeDir(input) {
  const target = resolveSafe(input, { allowMissing: true });
  if (target === config.root) throw new HttpError(409, '目录已存在');
  if (fs.existsSync(target)) throw new HttpError(409, '目标已存在');
  fs.mkdirSync(target, { recursive: false });
  return { path: target };
}

export function renamePath(fromInput, toInput) {
  const from = resolveSafe(fromInput);
  const to = resolveSafe(toInput, { allowMissing: true });
  if (from === config.root) throw new HttpError(403, '不能重命名根目录');
  if (to === config.root) throw new HttpError(409, '目标已存在');
  if (from === to) return { from, to };
  if (fs.existsSync(to)) throw new HttpError(409, '目标已存在');
  const parent = path.dirname(to);
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
    throw new HttpError(404, '目标目录不存在');
  }
  fs.renameSync(from, to);
  return { from, to };
}

export function removePath(input) {
  const target = resolveSafe(input);
  if (target === config.root) throw new HttpError(403, '不能删除根目录');
  fs.rmSync(target, { recursive: true, force: false });
  return { path: target };
}

export function uploadFile(dirInput, name, base64) {
  if (typeof name !== 'string' || !name.trim()) throw new HttpError(400, '文件名无效');
  if (name.length > 255) throw new HttpError(400, '文件名过长');
  if (name === '.' || name === '..' || name.includes('/') || name.includes('\\') || name.includes('\0')) {
    throw new HttpError(400, '文件名包含非法字符');
  }
  if (typeof base64 !== 'string') throw new HttpError(400, '文件数据无效');
  if (base64.length * 0.75 > config.maxUploadBytes + 1024) {
    throw new HttpError(413, '文件过大（最大 25 MB）');
  }

  const dir = resolveSafe(dirInput);
  if (!fs.statSync(dir).isDirectory()) throw new HttpError(400, '上传目标不是目录');
  const target = path.resolve(dir, name);
  if (!isWithinRoot(target)) throw new HttpError(403, '路径超出面板允许访问的根目录');
  if (fs.existsSync(target)) throw new HttpError(409, `文件已存在：${name}`);

  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length > config.maxUploadBytes) throw new HttpError(413, '文件过大（最大 25 MB）');
  fs.writeFileSync(target, buffer, { flag: 'wx', mode: 0o644 });
  return { path: target, name, size: buffer.length };
}

const INLINE_IMAGE_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
};

const DOWNLOAD_TYPES = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
  ...INLINE_IMAGE_TYPES,
};

/**
 * Sum the on-disk size of a directory asynchronously so the file manager can
 * show a size for folders without blocking the event loop. Never throws on
 * unreadable entries: returns `{ path, size, files, truncated }` with whatever
 * could be counted within the entry and time budget.
 */
export async function dirSize(input, options = {}) {
  const target = resolveSafe(input);
  const stat = await fs.promises.stat(target);
  if (!stat.isDirectory()) {
    return { path: target, size: stat.size, files: 1, truncated: false };
  }
  const maxEntries = Math.min(Math.max(Number(options.maxEntries) || 20000, 1), 200000);
  const timeBudgetMs = Math.min(Math.max(Number(options.timeBudgetMs) || 3500, 200), 15000);
  const deadline = Date.now() + timeBudgetMs;
  let total = 0;
  let files = 0;
  let truncated = false;
  let visited = 0;
  const visitedDirs = new Set([`${stat.dev}:${stat.ino}`]);
  const queue = [target];
  let head = 0;

  while (head < queue.length) {
    if (Date.now() > deadline) {
      truncated = true;
      break;
    }
    const dir = queue[head++];
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      visited += 1;
      if (visited > maxEntries || (visited % 256 === 0 && Date.now() > deadline)) {
        truncated = true;
        break;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        let realTarget;
        let childStat;
        try {
          realTarget = await fs.promises.realpath(fullPath);
          if (!isWithinRoot(realTarget)) continue;
          childStat = await fs.promises.stat(realTarget);
        } catch {
          continue;
        }
        if (childStat.isDirectory()) {
          const key = `${childStat.dev}:${childStat.ino}`;
          if (!visitedDirs.has(key)) {
            visitedDirs.add(key);
            queue.push(realTarget);
          }
        } else if (childStat.isFile()) {
          total += childStat.size;
          files += 1;
        }
      } else if (entry.isDirectory()) {
        let childStat;
        try {
          childStat = await fs.promises.lstat(fullPath);
        } catch {
          continue;
        }
        const key = `${childStat.dev}:${childStat.ino}`;
        if (!visitedDirs.has(key)) {
          visitedDirs.add(key);
          queue.push(fullPath);
        }
      } else if (entry.isFile()) {
        try {
          const childStat = await fs.promises.lstat(fullPath);
          total += childStat.size;
          files += 1;
        } catch {
          /* ignore unreadable */
        }
      }
    }
    if (truncated) break;
  }

  return { path: target, size: total, files, truncated };
}

export function prepareDownload(input, inline) {
  const target = resolveSafe(input);
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new HttpError(400, '只能下载普通文件');
  const name = path.basename(target);
  const ext = path.extname(name).toLowerCase();
  const allowInline = Boolean(inline) && Object.hasOwn(INLINE_IMAGE_TYPES, ext);
  return {
    path: target,
    stat,
    name,
    contentType: allowInline ? INLINE_IMAGE_TYPES[ext] : DOWNLOAD_TYPES[ext] || 'application/octet-stream',
    inline: allowInline,
  };
}
