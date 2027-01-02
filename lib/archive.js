import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { HttpError } from './http.js';
import { resolveSafe, isWithinRoot } from './files.js';

// Max total bytes that may be packed in a single request.
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 20000;
const CHUNK_SIZE = 256 * 1024;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Update(crc, buffer) {
  let c = crc >>> 0;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return c >>> 0;
}

function toDosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  const day = (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { time, date: day };
}

function toUnixMode(mode, isDir) {
  const typeBits = isDir ? 0o040000 : 0o100000;
  return (((mode & 0o7777) | typeBits) << 16) >>> 0;
}

function and16(value) {
  return value & 0xffff;
}

function encodeName(relative, isDir) {
  let normalized = relative.split(path.sep).join('/').replace(/^\/+/, '');
  if (isDir && !normalized.endsWith('/')) normalized += '/';
  return Buffer.from(normalized, 'utf8');
}

function buildLocalHeader(entry) {
  const nameBytes = encodeName(entry.relative, entry.isDir);
  const header = Buffer.alloc(30 + nameBytes.length);
  const { time, date } = toDosDateTime(entry.mtime);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0x0800 | (entry.isDir ? 0 : 0x0008), 6); // UTF-8 + data descriptor
  header.writeUInt16LE(0, 8); // stored, no compression
  header.writeUInt16LE(time, 10);
  header.writeUInt16LE(date, 12);
  header.writeUInt32LE(0, 14); // written in data descriptor for files
  header.writeUInt32LE(0, 18);
  header.writeUInt32LE(0, 22);
  header.writeUInt16LE(and16(nameBytes.length), 26);
  header.writeUInt16LE(0, 28);
  nameBytes.copy(header, 30);
  return { header, nameLength: nameBytes.length };
}

function buildDataDescriptor(entry) {
  const descriptor = Buffer.alloc(16);
  descriptor.writeUInt32LE(0x08074b50, 0); // signature
  descriptor.writeUInt32LE(entry.crc >>> 0, 4);
  descriptor.writeUInt32LE(entry.size >>> 0, 8);
  descriptor.writeUInt32LE(entry.size >>> 0, 12);
  return descriptor;
}

function buildCentralHeader(entry) {
  const nameBytes = encodeName(entry.relative, entry.isDir);
  const header = Buffer.alloc(46 + nameBytes.length);
  const { time, date } = toDosDateTime(entry.mtime);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(0x031e, 4); // version made by: unix + 3.0
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0800 | (entry.isDir ? 0 : 0x0008), 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(time, 12);
  header.writeUInt16LE(date, 14);
  header.writeUInt32LE(entry.isDir ? 0 : entry.crc >>> 0, 16);
  header.writeUInt32LE(entry.isDir ? 0 : entry.size >>> 0, 20);
  header.writeUInt32LE(entry.isDir ? 0 : entry.size >>> 0, 24);
  header.writeUInt16LE(and16(nameBytes.length), 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(toUnixMode(entry.mode, entry.isDir), 38);
  header.writeUInt32LE(entry.offset >>> 0, 42);
  nameBytes.copy(header, 46);
  return header;
}

function buildEndRecord(count, centralSize, centralOffset) {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(and16(count), 8);
  end.writeUInt16LE(and16(count), 10);
  end.writeUInt32LE(centralSize >>> 0, 12);
  end.writeUInt32LE(centralOffset >>> 0, 16);
  end.writeUInt16LE(0, 20);
  return end;
}

function writeAll(stream, buffer) {
  return new Promise((resolve, reject) => {
    if (stream.destroyed) {
      reject(new Error('下载连接已关闭'));
      return;
    }
    const onError = (error) => {
      clean();
      reject(error);
    };
    const onDrain = () => {
      clean();
      resolve();
    };
    const clean = () => {
      stream.off('error', onError);
      stream.off('drain', onDrain);
    };
    stream.once('error', onError);
    // Resolve on the write callback (buffer flushed) — faster than waiting for 'drain'
    // only when the buffer is full, and still honors backpressure.
    const ok = stream.write(buffer, (error) => {
      if (error) {
        clean();
        reject(error);
        return;
      }
      clean();
      resolve();
    });
    if (!ok) stream.once('drain', onDrain);
  });
}

function collectEntries(inputs, baseDir) {
  const entries = [];
  const seen = new Set();
  const activeDirs = new Set();
  let totalBytes = 0;
  let truncated = false;

  const addEntry = (fullPath, relative, stat, isDir) => {
    if (!relative || seen.has(relative)) return;
    if (entries.length >= MAX_ARCHIVE_ENTRIES) {
      truncated = true;
      return;
    }
    seen.add(relative);
    entries.push({
      relative,
      fullPath,
      isDir,
      size: isDir ? 0 : stat.size,
      mtime: stat.mtime,
      mode: stat.mode,
      crc: 0,
      offset: 0,
    });
    if (!isDir) totalBytes += stat.size;
  };

  const walk = (fullPath, relative, includeSelf) => {
    if (truncated) return;
    let stat;
    try {
      stat = fs.lstatSync(fullPath);
    } catch {
      return;
    }
    let resolvedPath = fullPath;
    let targetStat = stat;
    if (stat.isSymbolicLink()) {
      try {
        resolvedPath = fs.realpathSync(fullPath);
        if (!isWithinRoot(resolvedPath)) return; // 防止符号链接逃逸根目录
        targetStat = fs.statSync(resolvedPath);
      } catch {
        return; // 断开的符号链接直接跳过
      }
    }
    if (targetStat.isDirectory()) {
      const dirKey = `${targetStat.dev}:${targetStat.ino}`;
      if (activeDirs.has(dirKey)) return; // 防止循环符号链接无限递归
      activeDirs.add(dirKey);
      try {
        if (includeSelf) addEntry(resolvedPath, relative, targetStat, true);
        let children = [];
        try {
          children = fs.readdirSync(resolvedPath);
        } catch {
          return;
        }
        children.sort((a, b) => a.localeCompare(b));
        for (const child of children) {
          walk(path.join(resolvedPath, child), relative ? path.join(relative, child) : child, true);
          if (truncated) return;
        }
      } finally {
        activeDirs.delete(dirKey);
      }
      return;
    }
    if (targetStat.isFile()) {
      addEntry(resolvedPath, relative, targetStat, false);
    }
  };

  for (const input of inputs) {
    const target = resolveSafe(input);
    const rel = path.relative(baseDir, target);
    const archiveRelative = inputs.length === 1 && rel && !rel.startsWith('..') ? rel : path.basename(target);
    walk(target, archiveRelative, inputs.length > 1 || !archiveRelative.includes(path.sep));
  }

  return { entries, totalBytes, truncated };
}

function sanitizeZipName(name) {
  let clean = String(name).replace(/[\\/\0\r\n]/g, '_').trim();
  if (!clean) clean = 'archive';
  if (!clean.toLowerCase().endsWith('.zip')) clean += '.zip';
  return clean;
}

export function prepareArchive(body) {
  const rawPaths = Array.isArray(body?.paths) ? body.paths : [];
  const paths = rawPaths.filter((item) => typeof item === 'string' && item.length > 0);
  if (paths.length === 0) throw new HttpError(400, '请选择要打包的文件或目录');
  if (paths.length > 512) throw new HttpError(400, '一次最多打包 512 项');

  const requestedBase = typeof body?.base === 'string' && body.base ? body.base : '';
  let baseDir = config.root;
  if (requestedBase) {
    try {
      const candidate = resolveSafe(requestedBase);
      if (fs.statSync(candidate).isDirectory()) baseDir = candidate;
    } catch {
      baseDir = config.root;
    }
  }

  const { entries, totalBytes, truncated } = collectEntries(paths, baseDir);
  if (entries.length === 0) throw new HttpError(404, '所选路径不存在或无法访问');
  if (totalBytes > MAX_ARCHIVE_BYTES) {
    throw new HttpError(413, '待打包内容过大（最大 512 MB）');
  }

  const zipName = sanitizeZipName(
    typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : `${path.basename(baseDir) || 'archive'}.zip`,
  );

  return { entries, totalBytes, truncated, zipName };
}

export async function streamArchive(res, archive) {
  const { entries, zipName } = archive;
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${zipName.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });

  let offset = 0;
  try {
    for (const entry of entries) {
      const localOffset = offset;
      const { header, nameLength } = buildLocalHeader(entry);
      await writeAll(res, header);
      offset += nameLength + 30;
      if (entry.isDir) {
        entry.offset = localOffset;
        continue;
      }

      // Single-pass async stream: compute running CRC-32 and byte count while streaming.
      let runningCrc = 0xffffffff;
      let size = 0;
      const readStream = fs.createReadStream(entry.fullPath, { highWaterMark: CHUNK_SIZE });
      try {
        for await (const chunk of readStream) {
          runningCrc = crc32Update(runningCrc, chunk);
          size += chunk.length;
          await writeAll(res, chunk);
          offset += chunk.length;
        }
      } finally {
        readStream.destroy();
      }

      entry.crc = (runningCrc ^ 0xffffffff) >>> 0;
      entry.size = size;

      const descriptor = buildDataDescriptor(entry);
      await writeAll(res, descriptor);
      offset += descriptor.length;
      entry.offset = localOffset;
    }

    const centralChunks = [];
    let centralSize = 0;
    for (const entry of entries) {
      const header = buildCentralHeader(entry);
      centralChunks.push(header);
      centralSize += header.length;
    }
    const centralOffset = offset;
    await writeAll(res, Buffer.concat(centralChunks, centralSize));
    await writeAll(res, buildEndRecord(entries.length, centralSize, centralOffset));
    res.end();
  } catch (error) {
    if (!res.writableEnded) res.destroy();
    throw error;
  }
}
