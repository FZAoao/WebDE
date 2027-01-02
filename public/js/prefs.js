const STORAGE_KEY = 'webde.prefs.v1';

export const THEMES = [
  { id: 'dark', name: '深色' },
  { id: 'light', name: '浅色' },
];

export const ACCENT_COLORS = [
  { id: 'blue', name: '海蓝', color: '#4285F4' },
  { id: 'purple', name: '薰衣草', color: '#8E63CE' },
  { id: 'green', name: '薄荷绿', color: '#388E5A' },
  { id: 'rose', name: '玫瑰红', color: '#C34867' },
  { id: 'orange', name: '暖橙', color: '#D46A22' },
];

export const WALLPAPERS = [
  { id: 'aurora', name: '极光' },
  { id: 'midnight', name: '午夜' },
  { id: 'sunset', name: '晚霞' },
  { id: 'forest', name: '深林' },
  { id: 'ocean', name: '深海' },
  { id: 'dawn', name: '晨雾' },
  { id: 'custom', name: '自定义图片' },
];

const DEFAULT_PREFS = { theme: 'dark', accent: 'blue', wallpaper: 'aurora', wallpaperImage: '' };

export function isSafeWallpaperUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2 * 1024 * 1024) return false;
  if (/[\r\n"'()<>\\]/.test(trimmed)) return false;
  return /^(https?:\/\/|data:image\/[a-z0-9.+-]+;base64,|\/api\/download\?)/i.test(trimmed);
}

function normalizePrefs(value) {
  const prefs = { ...DEFAULT_PREFS };
  if (value && typeof value === 'object') {
    if (THEMES.some((theme) => theme.id === value.theme)) prefs.theme = value.theme;
    if (ACCENT_COLORS.some((accent) => accent.id === value.accent)) prefs.accent = value.accent;
    if (WALLPAPERS.some((wallpaper) => wallpaper.id === value.wallpaper)) prefs.wallpaper = value.wallpaper;
    if (isSafeWallpaperUrl(value.wallpaperImage)) prefs.wallpaperImage = value.wallpaperImage.trim();
  }
  return prefs;
}

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return normalizePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function applyPrefs(prefs = loadPrefs()) {
  const normalized = normalizePrefs(prefs);
  document.documentElement.dataset.theme = normalized.theme;
  document.documentElement.dataset.accent = normalized.accent;
  document.documentElement.dataset.wallpaper = normalized.wallpaper;
  document.documentElement.style.colorScheme = normalized.theme;
  if (normalized.wallpaper === 'custom' && isSafeWallpaperUrl(normalized.wallpaperImage)) {
    document.documentElement.style.setProperty('--wallpaper-bg', `url("${normalized.wallpaperImage}") center/cover no-repeat fixed`);
  } else {
    document.documentElement.style.removeProperty('--wallpaper-bg');
  }
  return normalized;
}

export function savePrefs(patch) {
  const next = normalizePrefs({ ...loadPrefs(), ...patch });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* 存储不可用时仅应用当前会话 */
  }
  applyPrefs(next);
  window.dispatchEvent(new CustomEvent('webde:prefs-changed', { detail: next }));
  return next;
}
