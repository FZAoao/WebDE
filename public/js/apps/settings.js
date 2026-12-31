import { loadPrefs, savePrefs, THEMES, WALLPAPERS } from '../prefs.js';
import { escapeHtml } from '../utils.js';
import { toast } from '../ui.js';

function mount(container, ctx) {
  const session = ctx.session || {};
  let prefs = loadPrefs();
  let destroyed = false;

  container.innerHTML = `
    <div class="settings-app">
      <div class="settings-scroll">
        <div class="settings-hero">
          <div class="settings-avatar"><i class="layui-icon layui-icon-user" aria-hidden="true"></i></div>
          <div>
            <h2>${escapeHtml(session.user || '用户')}@${escapeHtml(session.hostname || 'server')}</h2>
            <p>个性化你的 WebDE 桌面外观与会话</p>
          </div>
        </div>

        <section class="settings-section">
          <h3><i class="layui-icon layui-icon-theme" aria-hidden="true"></i>外观</h3>
          <div class="setting-block">
            <div class="setting-label">
              <strong>主题模式</strong>
              <p>切换深色或浅色界面，立即生效并保存在当前浏览器。</p>
            </div>
            <div class="layui-form settings-theme-form" lay-filter="settings-theme">
              ${THEMES.map((theme) => `
                <input type="radio" name="settings-theme" value="${escapeHtml(theme.id)}" title="${escapeHtml(theme.name)}" ${prefs.theme === theme.id ? 'checked' : ''}>
              `).join('')}
            </div>
          </div>

          <div class="setting-block">
            <div class="setting-label">
              <strong>桌面壁纸</strong>
              <p>选择一款壁纸，登录界面与桌面会同步更换。</p>
            </div>
            <div class="wallpaper-grid" role="group" aria-label="桌面壁纸">
              ${WALLPAPERS.map((wallpaper) => `
                <button type="button" class="wp-swatch${prefs.wallpaper === wallpaper.id ? ' active' : ''}" data-wallpaper="${escapeHtml(wallpaper.id)}" aria-pressed="${prefs.wallpaper === wallpaper.id ? 'true' : 'false'}" title="${escapeHtml(wallpaper.name)}">
                  <span class="wp-preview" data-wp="${escapeHtml(wallpaper.id)}"></span>
                  <span class="wp-name">${escapeHtml(wallpaper.name)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        </section>

        <section class="settings-section">
          <h3><i class="layui-icon layui-icon-username" aria-hidden="true"></i>会话与账户</h3>
          <div class="settings-account">
            <div><span>当前用户</span><strong>${escapeHtml(session.user || '-')}</strong></div>
            <div><span>主机名</span><strong>${escapeHtml(session.hostname || '-')}</strong></div>
            <div><span>面板根目录</span><strong class="mono">${escapeHtml(session.root || '-')}</strong></div>
            <div><span>主目录</span><strong class="mono">${escapeHtml(session.home || '-')}</strong></div>
          </div>
          <div class="settings-actions">
            <button type="button" class="tool-btn" data-action="lock">
              <i class="layui-icon layui-icon-lock" aria-hidden="true"></i><span>锁定屏幕</span>
            </button>
            <button type="button" class="tool-btn danger" data-action="logout">
              <i class="layui-icon layui-icon-logout" aria-hidden="true"></i><span>退出登录</span>
            </button>
          </div>
        </section>

        <section class="settings-section settings-about">
          <h3><i class="layui-icon layui-icon-about" aria-hidden="true"></i>关于</h3>
          <p>WebDE v${escapeHtml(session.version || '1.0.0')} · 基于 LayUI ${escapeHtml(session.layui || '2.14.0')} 构建的 Web 服务器面板。</p>
          <p class="settings-shortcuts">快捷键：<kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>T</kbd> 打开终端，<kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>L</kbd> 锁定屏幕。</p>
        </section>
      </div>
    </div>
  `;

  const themeFormEl = container.querySelector('.settings-theme-form');
  const wallpaperGridEl = container.querySelector('.wallpaper-grid');

  try {
    window.layui?.form?.render(null, 'settings-theme');
  } catch (error) {
    console.warn('[WebDE] LayUI 表单渲染失败，使用原生控件', error);
  }

  function updateControls(nextPrefs) {
    for (const input of themeFormEl.querySelectorAll('input[name="settings-theme"]')) {
      input.checked = input.value === nextPrefs.theme;
    }
    try {
      window.layui?.form?.render(null, 'settings-theme');
    } catch {
      /* ignore */
    }
    for (const button of wallpaperGridEl.querySelectorAll('.wp-swatch')) {
      const active = button.dataset.wallpaper === nextPrefs.wallpaper;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function handlePrefsChanged(event) {
    if (destroyed) return;
    prefs = event.detail || loadPrefs();
    updateControls(prefs);
  }

  window.addEventListener('webde:prefs-changed', handlePrefsChanged);

  themeFormEl.addEventListener('change', (event) => {
    const input = event.target.closest('input[name="settings-theme"]');
    if (!input) return;
    prefs = savePrefs({ theme: input.value });
    updateControls(prefs);
    toast(`已切换为${input.value === 'dark' ? '深色' : '浅色'}主题`, 1, 1200);
  });

  wallpaperGridEl.addEventListener('click', (event) => {
    const button = event.target.closest('.wp-swatch');
    if (!button) return;
    prefs = savePrefs({ wallpaper: button.dataset.wallpaper });
    updateControls(prefs);
    const name = WALLPAPERS.find((item) => item.id === button.dataset.wallpaper)?.name || '';
    if (name) toast(`已更换壁纸：${name}`, 1, 1200);
  });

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
  icon: 'layui-icon-set',
  color: '#9aa7b8',
  singleton: true,
  defaultSize: { width: 820, height: 620 },
  minSize: { width: 420, height: 320 },
  mount,
};
