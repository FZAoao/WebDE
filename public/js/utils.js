export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return char;
    }
  });
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function formatBytes(bytes, digits = 1) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '-';
  if (value === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const exponent = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const size = value / 1024 ** exponent;
  const precision = exponent === 0 ? 0 : size >= 100 ? 0 : digits;
  return `${size.toFixed(precision)} ${units[exponent]}`;
}

export function formatPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0%';
  return `${n.toFixed(n >= 10 ? 0 : 1)}%`;
}

export function formatUptime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时 ${minutes} 分`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分钟`;
  return `${total} 秒`;
}

export function formatDateTime(ms, withSeconds = false) {
  const value = Number(ms);
  if (!Number.isFinite(value)) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const pad = (n) => String(n).padStart(2, '0');
  const parts = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ];
  const time = [
    pad(date.getHours()),
    pad(date.getMinutes()),
    ...(withSeconds ? [pad(date.getSeconds())] : []),
  ];
  return `${parts.join('-')} ${time.join(':')}`;
}

export function formatClockTime(date, withSeconds = false) {
  const pad = (n) => String(n).padStart(2, '0');
  return [pad(date.getHours()), pad(date.getMinutes()), ...(withSeconds ? [pad(date.getSeconds())] : [])].join(':');
}

export function formatClockDate(date) {
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return `${date.getMonth() + 1}月${date.getDate()}日 ${weekdays[date.getDay()]}`;
}

export function normalizePath(input) {
  const raw = String(input ?? '');
  if (!raw) return '/';
  const absolute = raw.startsWith('/');
  const parts = [];
  for (const segment of raw.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
      else if (!absolute) parts.push('..');
    } else {
      parts.push(segment);
    }
  }
  const joined = parts.join('/');
  if (absolute) return `/${joined}`;
  return joined || '.';
}

export function joinPath(base, name) {
  if (!name) return normalizePath(base);
  if (String(name).startsWith('/')) return normalizePath(name);
  const baseClean = String(base || '/').replace(/\/+$/, '');
  return normalizePath(`${baseClean}/${name}`);
}

export function dirname(input) {
  const normalized = normalizePath(input);
  if (normalized === '/') return '/';
  const index = normalized.lastIndexOf('/');
  if (index <= 0) return '/';
  return normalized.slice(0, index);
}

export function basename(input) {
  const normalized = normalizePath(input);
  if (normalized === '/') return '/';
  const index = normalized.lastIndexOf('/');
  return index < 0 ? normalized : normalized.slice(index + 1);
}

export function isWithin(root, target) {
  if (!root || !target) return false;
  const cleanRoot = root === '/' ? '/' : root.replace(/\/+$/, '');
  const cleanTarget = target === '/' ? '/' : target.replace(/\/+$/, '');
  if (cleanRoot === '/') return cleanTarget.startsWith('/');
  return cleanTarget === cleanRoot || cleanTarget.startsWith(`${cleanRoot}/`);
}

export function prettyPath(path, home) {
  const normalized = String(path || '/');
  if (!home) return normalized;
  const cleanHome = home.replace(/\/+$/, '') || '/';
  if (normalized === cleanHome) return '~';
  if (cleanHome !== '/' && normalized.startsWith(`${cleanHome}/`)) {
    return `~${normalized.slice(cleanHome.length)}`;
  }
  return normalized;
}

export function expandHome(input, home) {
  const raw = String(input ?? '').trim();
  if (raw === '~') return home || '/';
  if (raw.startsWith('~/')) return joinPath(home || '/', raw.slice(2));
  return normalizePath(raw);
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg']);
const TEXT_FRIENDLY_EXTS = new Set([
  'txt', 'md', 'markdown', 'log', 'json', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'html', 'htm', 'css', 'scss',
  'less', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'env', 'sh', 'bash', 'zsh', 'fish', 'py', 'rb',
  'go', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'java', 'kt', 'php', 'sql', 'lua', 'pl', 'service', 'socket',
  'properties', 'gitignore', 'dockerfile', 'makefile', 'csv', 'tsv', 'lock', 'list', 'repo', 'rules',
]);
const BINARY_EXTS = new Set([
  'zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'zst', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'bin', 'exe', 'dll', 'so',
  'dylib', 'o', 'a', 'class', 'jar', 'war', 'iso', 'img', 'deb', 'rpm', 'apk', 'woff', 'woff2', 'ttf', 'otf',
  'eot', 'db', 'sqlite', 'sqlite3', 'wasm', 'pyc', 'pyo', 'dat', 'cache', 'swp',
]);
const ARCHIVE_EXTS = new Set(['zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'zst']);
const CODE_EXTS = new Set([
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'html', 'htm', 'css', 'scss', 'less', 'json', 'xml', 'yml', 'yaml',
  'toml', 'ini', 'conf', 'sh', 'bash', 'zsh', 'py', 'rb', 'go', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'java',
  'kt', 'php', 'sql', 'lua', 'pl', 'vue', 'svelte',
]);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac']);
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv']);

export function extOf(name) {
  const str = String(name || '');
  const index = str.lastIndexOf('.');
  if (index <= 0) return '';
  return str.slice(index + 1).toLowerCase();
}

export function isImageFile(name) {
  return IMAGE_EXTS.has(extOf(name));
}

export function isProbablyText(name) {
  const ext = extOf(name);
  if (!ext) return true;
  if (BINARY_EXTS.has(ext)) return false;
  if (IMAGE_EXTS.has(ext)) return false;
  if (TEXT_FRIENDLY_EXTS.has(ext)) return true;
  if (CODE_EXTS.has(ext)) return true;
  return false;
}

export function fileVisual(entry) {
  if (entry.isDir) {
    return { icon: entry.isSymlink ? 'layui-icon-share' : 'layui-icon-folder', cls: 'folder' };
  }
  const ext = extOf(entry.name);
  if (IMAGE_EXTS.has(ext)) return { icon: 'layui-icon-picture', cls: 'image' };
  if (ARCHIVE_EXTS.has(ext)) return { icon: 'layui-icon-template-1', cls: 'archive' };
  if (CODE_EXTS.has(ext)) return { icon: 'layui-icon-fonts-code', cls: 'code' };
  if (AUDIO_EXTS.has(ext)) return { icon: 'layui-icon-music', cls: 'audio' };
  if (VIDEO_EXTS.has(ext)) return { icon: 'layui-icon-video', cls: 'video' };
  if (ext === 'pdf') return { icon: 'layui-icon-read', cls: 'pdf' };
  if (ext === 'md' || ext === 'markdown') return { icon: 'layui-icon-note', cls: 'doc' };
  if (ext === 'log') return { icon: 'layui-icon-log', cls: 'log' };
  if (TEXT_FRIENDLY_EXTS.has(ext)) return { icon: 'layui-icon-file-b', cls: 'doc' };
  return { icon: 'layui-icon-file', cls: 'file' };
}

export function stripAnsi(input) {
  const text = String(input ?? '');
  return text
    .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b[@-_]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

export function errorMessage(error, fallback = '操作失败') {
  if (!error) return fallback;
  if (typeof error === 'string') return error;
  return error.message || fallback;
}
