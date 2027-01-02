import { loadPrefs, savePrefs, isSafeWallpaperUrl, THEMES, ACCENT_COLORS, WALLPAPERS } from '../prefs.js';
import { escapeHtml } from '../utils.js';
import { toast } from '../ui.js';

function mount(container, ctx) {
  const session = ctx.session || {};
  let prefs = loadPrefs();
  let destroyed = false;

  const themeIcons = { dark: 'dark_mode', light: 'light_mode' };

  container.innerHTML = `
    <div class="settings-app">
      <div class="settings-scroll">
        <div class="settings-hero">
          <div class="settings-avatar"><span class="material-symbols-rounded" aria-hidden="true">person</span></div>
          <div>
            <h2>${escapeHtml(session.user || '用户')}@${escapeHtml(session.hostname || 'server')}</h2>
            <p>个性化你的 WebDE 桌面外观与会话</p>
          </div>
        </div>

        <section class="settings-section">
          <h3><span class="material-symbols-rounded" aria-hidden="true">palette</span>外观</h3>
          <div class="setting-block">
            <div class="setting-label">
              <strong>主题模式</strong>
              <p>切换深色或浅色界面，立即生效并保存在当前浏览器。</p>
            </div>
            <div class="m3-segmented settings-theme-form" role="radiogroup" aria-label="主题模式">
              ${THEMES.map((theme) => `
                <button type="button" class="m3-seg-btn${prefs.theme === theme.id ? ' active' : ''}" role="radio" aria-checked="${prefs.theme === theme.id ? 'true' : 'false'}" data-theme="${escapeHtml(theme.id)}">
                  <span class="material-symbols-rounded m3-seg-check" aria-hidden="true">check</span>
                  <span class="material-symbols-rounded m3-seg-icon" aria-hidden="true">${themeIcons[theme.id] || 'contrast'}</span>
                  <span>${escapeHtml(theme.name)}</span>
                </button>
              `).join('')}
            </div>
          </div>

          <div class="setting-block">
            <div class="setting-label">
              <strong>界面主题色</strong>
              <p>选择桌面与应用的强调色，立即生效并保存在当前浏览器。</p>
            </div>
            <div class="accent-grid" role="group" aria-label="界面主题色">
              ${ACCENT_COLORS.map((accent) => `
                <button type="button" class="accent-swatch${prefs.accent === accent.id ? ' active' : ''}" data-accent="${escapeHtml(accent.id)}" aria-pressed="${prefs.accent === accent.id ? 'true' : 'false'}">
                  <span class="accent-preview" style="--swatch-color:${escapeHtml(accent.color)}" aria-hidden="true"></span>
                  <span>${escapeHtml(accent.name)}</span>
                  <span class="material-symbols-rounded accent-check" aria-hidden="true">check</span>
                </button>
              `).join('')}
            </div>
          </div>

          <div class="setting-block">
            <div class="setting-label">
              <strong>桌面壁纸</strong>
              <p>选择一款 Material You 风格壁纸，登录界面与桌面会同步更换。</p>
            </div>
            <div class="wallpaper-grid" role="group" aria-label="桌面壁纸">
              ${WALLPAPERS.map((wallpaper) => `
                <button type="button" class="wp-swatch${prefs.wallpaper === wallpaper.id ? ' active' : ''}" data-wallpaper="${escapeHtml(wallpaper.id)}" aria-pressed="${prefs.wallpaper === wallpaper.id ? 'true' : 'false'}" title="${escapeHtml(wallpaper.name)}">
                  <span class="wp-preview" data-wp="${escapeHtml(wallpaper.id)}"></span>
                  <span class="wp-name">${escapeHtml(wallpaper.name)}</span>
                </button>
              `).join('')}
            </div>
            <div class="setting-block custom-wallpaper-input" style="margin-top:12px;${prefs.wallpaper === 'custom' ? '' : 'display:none;'}">
              <div class="setting-label">
                <strong>自定义图片 URL</strong>
                <p>输入图片地址，支持 http/https 或 data URL。</p>
              </div>
              <div class="custom-wp-row">
                <input type="text" class="ui-input" id="custom-wallpaper-url" value="${escapeHtml(prefs.wallpaperImage || '')}" placeholder="https://example.com/wallpaper.jpg">
                <button type="button" class="tool-btn primary" data-action="apply-custom-wallpaper">应用</button>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section">
          <h3><span class="material-symbols-rounded" aria-hidden="true">account_circle</span>会话与账户</h3>
          <div class="settings-account">
            <div><span>当前用户</span><strong>${escapeHtml(session.user || '-')}</strong></div>
            <div><span>主机名</span><strong>${escapeHtml(session.hostname || '-')}</strong></div>
            <div><span>面板根目录</span><strong class="mono">${escapeHtml(session.root || '-')}</strong></div>
            <div><span>主目录</span><strong class="mono">${escapeHtml(session.home || '-')}</strong></div>
          </div>
          <div class="settings-actions">
            <button type="button" class="tool-btn" data-action="lock">
              <span class="material-symbols-rounded" aria-hidden="true">lock</span><span>锁定屏幕</span>
            </button>
            <button type="button" class="tool-btn danger" data-action="logout">
              <span class="material-symbols-rounded" aria-hidden="true">logout</span><span>退出登录</span>
            </button>
          </div>
        </section>

        <section class="settings-section settings-about">
          <h3><span class="material-symbols-rounded" aria-hidden="true">info</span>关于</h3>
          <p>WebDE v${escapeHtml(session.version || '1.0.0')} · 基于 Google Material Design 3 规范构建的 Web 服务器面板。</p>
          <p class="settings-shortcuts">快捷键：<kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>T</kbd> 打开终端，<kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>L</kbd> 锁定屏幕。</p>
        </section>
      </div>
    </div>
  `;

  const themeFormEl = container.querySelector('.settings-theme-form');
  const accentGridEl = container.querySelector('.accent-grid');
  const wallpaperGridEl = container.querySelector('.wallpaper-grid');

  function updateControls(nextPrefs) {
    for (const btn of themeFormEl.querySelectorAll('.m3-seg-btn')) {
      const active = btn.dataset.theme === nextPrefs.theme;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    for (const button of accentGridEl.querySelectorAll('.accent-swatch')) {
      const active = button.dataset.accent === nextPrefs.accent;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const button of wallpaperGridEl.querySelectorAll('.wp-swatch')) {
      const active = button.dataset.wallpaper === nextPrefs.wallpaper;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    const customInput = container.querySelector('.custom-wallpaper-input');
    if (customInput) customInput.style.display = nextPrefs.wallpaper === 'custom' ? '' : 'none';
    const urlInput = container.querySelector('#custom-wallpaper-url');
    if (urlInput && nextPrefs.wallpaperImage) urlInput.value = nextPrefs.wallpaperImage;
  }

  function handlePrefsChanged(event) {
    if (destroyed) return;
    prefs = event.detail || loadPrefs();
    updateControls(prefs);
  }

  window.addEventListener('webde:prefs-changed', handlePrefsChanged);

  themeFormEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.m3-seg-btn');
    if (!btn) return;
    const nextTheme = btn.dataset.theme;
    if (nextTheme === prefs.theme) return;
    prefs = savePrefs({ theme: nextTheme });
    updateControls(prefs);
    toast(`已切换为${nextTheme === 'dark' ? '深色' : '浅色'}主题`, 1, 1400);
  });

  accentGridEl.addEventListener('click', (event) => {
    const button = event.target.closest('.accent-swatch');
    if (!button || button.dataset.accent === prefs.accent) return;
    prefs = savePrefs({ accent: button.dataset.accent });
    updateControls(prefs);
    const name = ACCENT_COLORS.find((item) => item.id === button.dataset.accent)?.name || '';
    if (name) toast(`已切换为${name}主题色`, 1, 1400);
  });

  wallpaperGridEl.addEventListener('click', (event) => {
    const button = event.target.closest('.wp-swatch');
    if (!button) return;
    prefs = savePrefs({ wallpaper: button.dataset.wallpaper });
    updateControls(prefs);
    const name = WALLPAPERS.find((item) => item.id === button.dataset.wallpaper)?.name || '';
    if (name) toast(`已更换壁纸：${name}`, 1, 1400);
    const customInput = container.querySelector('.custom-wallpaper-input');
    if (customInput) customInput.style.display = button.dataset.wallpaper === 'custom' ? '' : 'none';
  });

  const applyBtn = container.querySelector('[data-action="apply-custom-wallpaper"]');
  if (applyBtn) {
    applyBtn.addEventListener('click', () => {
      const input = container.querySelector('#custom-wallpaper-url');
      const url = input?.value?.trim() || '';
      if (!url) { toast('请输入图片 URL', 2, 1800); return; }
      if (!isSafeWallpaperUrl(url)) { toast('图片地址无效：仅支持 http(s) 或 data:image 格式，且不能包含引号/括号', 2, 2600); return; }
      prefs = savePrefs({ wallpaper: 'custom', wallpaperImage: url });
      updateControls(prefs);
      toast('已应用自定义壁纸', 1, 1400);
    });
  }

  container.querySelector('.settings-actions').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'lock') {
      window.dispatchEvent(new CustomEvent('webde:lock-request'));
    } else if (button.dataset.action === 'logout') {
      window.dispatchEvent(new CustomEvent('webde:logout-request'));
    }
  });

  ctx.onClose(() => {
    destroyed = true;
    window.removeEventListener('webde:prefs-changed', handlePrefsChanged);
  });

  return () => {
    destroyed = true;
    window.removeEventListener('webde:prefs-changed', handlePrefsChanged);
  };
}

export default {
  id: 'settings',
  name: '设置',
  description: '调整主题、壁纸与会话选项',
  icon: 'settings',
  color: '#8AB4F8',
  singleton: true,
  defaultSize: { width: 820, height: 620 },
  minSize: { width: 420, height: 320 },
  mount,
};
