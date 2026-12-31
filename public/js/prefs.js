const STORAGE_KEY = 'webde.prefs.v1';

export const THEMES = [
  { id: 'dark', name: '深色' },
  { id: 'light', name: '浅色' },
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

const DEFAULT_PREFS = { theme: 'dark', wallpaper: 'aurora', wallpaperImage: '' };

function normalizePrefs(value) {
  const prefs = { ...DEFAULT_PREFS };
  if (value && typeof value === 'object') {
    if (THEMES.some((theme) => theme.id === value.theme)) prefs.theme = value.theme;
    if (WALLPAPERS.some((wallpaper) => wallpaper.id === value.wallpaper)) prefs.wallpaper = value.wallpaper;
    if (typeof value.wallpaperImage === 'string') prefs.wallpaperImage = value.wallpaperImage;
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
  document.documentElement.dataset.wallpaper = normalized.wallpaper;
  document.documentElement.style.colorScheme = normalized.theme;
  if (normalized.wallpaper === 'custom' && normalized.wallpaperImage) {
    document.documentElement.style.setProperty('--wallpaper-bg', `url('${normalized.wallpaperImage}') center/cover no-repeat fixed`);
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
