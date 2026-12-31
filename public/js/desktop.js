import { api } from './api.js';
import { WindowManager } from './wm.js';
import { APPS, APP_LIST } from './apps/index.js';
import { loadPrefs, applyPrefs } from './prefs.js';
import {
  escapeHtml,
  formatClockTime,
  formatClockDate,
  formatPercent,
  formatBytes,
  clamp,
} from './utils.js';

export function initDesktop({ session, onLock, onLogout }) {
  applyPrefs(loadPrefs());

  const desktopEl = document.getElementById('desktop');
  const layerEl = document.getElementById('windows-layer');
  const taskListEl = document.getElementById('task-list');
  const startBtn = document.getElementById('start-btn');
  const startMenu = document.getElementById('start-menu');
  const startSearchInput = startMenu.querySelector('.start-search-input');
  const startAppsEl = startMenu.querySelector('.start-apps');
  const startEmptyEl = startMenu.querySelector('.start-empty');
  const desktopIconsEl = document.getElementById('desktop-icons');
  const quickLaunchEl = document.getElementById('quick-launch');
  const trayStatsBtn = document.getElementById('tray-stats');
  const trayCpuEl = document.getElementById('tray-cpu');
  const trayMemEl = document.getElementById('tray-mem');
  const trayClockBtn = document.getElementById('tray-clock');
  const trayDateEl = document.getElementById('tray-date');
  const trayTimeEl = document.getElementById('tray-time');
  const trayUserBtn = document.getElementById('tray-user');
  const trayMenu = document.getElementById('tray-menu');
  const contextMenu = document.getElementById('context-menu');
  const desktopArea = document.getElementById('desktop-area');

  const userName = session.user || 'root';
  const hostName = session.hostname || 'server';
  const avatarLetter = userName.slice(0, 1).toUpperCase() || 'U';
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;

  let locked = false;
  let destroyed = false;

  const wm = new WindowManager({
    layerEl,
    taskListEl,
    apps: APPS,
    session,
  });

  function appTile(app) {
    return `<span class="app-tile" style="--app-color:${app.color || '#6ea8ff'}"><i class="layui-icon ${app.icon}" aria-hidden="true"></i></span>`;
  }

  function launch(appId, args) {
    closeStartMenu();
    closeTrayMenu();
    closeContextMenu();
    if (locked) return null;
    return wm.launch(appId, args);
  }

  const quickApps = ['files', 'terminal', 'monitor'];
  quickLaunchEl.innerHTML = quickApps.map((id) => {
    const app = APPS[id];
    return `<button type="button" class="quick-btn" data-app="${escapeHtml(id)}" title="${escapeHtml(app.name)}" aria-label="${escapeHtml(app.name)}"><i class="layui-icon ${app.icon}" style="color:${app.color}" aria-hidden="true"></i></button>`;
  }).join('');
  quickLaunchEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-app]');
    if (button) launch(button.dataset.app);
  });

  desktopIconsEl.innerHTML = APP_LIST.map((app) => `
    <button type="button" class="desk-icon" data-app="${escapeHtml(app.id)}" title="双击打开 ${escapeHtml(app.name)}">
      ${appTile(app)}
      <span class="desk-label">${escapeHtml(app.name)}</span>
    </button>
  `).join('');

  desktopIconsEl.addEventListener('click', (event) => {
    const button = event.target.closest('.desk-icon');
    if (!button) return;
    event.stopPropagation();
    for (const item of desktopIconsEl.querySelectorAll('.desk-icon')) {
      item.classList.toggle('selected', item === button);
    }
    if (coarsePointer) launch(button.dataset.app);
  });

  desktopIconsEl.addEventListener('dblclick', (event) => {
    const button = event.target.closest('.desk-icon');
    if (!button || coarsePointer) return;
    launch(button.dataset.app);
  });

  desktopIconsEl.addEventListener('keydown', (event) => {
    const button = event.target.closest('.desk-icon');
    if (!button) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      launch(button.dataset.app);
    }
  });

  startMenu.querySelector('.start-host').textContent = hostName;
  startMenu.querySelector('.start-version').textContent = `v${session.version || '1.0.0'}`;
  startMenu.querySelector('.start-username').textContent = `${userName}@${hostName}`;
  startMenu.querySelector('.start-avatar').textContent = avatarLetter;

  startAppsEl.innerHTML = APP_LIST.map((app) => `
    <button type="button" class="start-app" data-app="${escapeHtml(app.id)}">
      ${appTile(app)}
      <span class="start-app-text">
        <strong>${escapeHtml(app.name)}</strong>
        <small>${escapeHtml(app.description || '')}</small>
      </span>
    </button>
  `).join('');

  function filterStartApps(query) {
    const keyword = query.trim().toLowerCase();
    let visibleCount = 0;
    for (const button of startAppsEl.querySelectorAll('.start-app')) {
      const app = APPS[button.dataset.app];
      const haystack = `${app.name} ${app.description || ''} ${app.id}`.toLowerCase();
      const visible = !keyword || haystack.includes(keyword);
      button.hidden = !visible;
      if (visible) visibleCount += 1;
    }
    startEmptyEl.hidden = visibleCount > 0;
  }

  function openStartMenu() {
    if (locked) return;
    closeTrayMenu();
    closeContextMenu();
    startSearchInput.value = '';
    filterStartApps('');
    startMenu.hidden = false;
    startBtn.classList.add('active');
    startBtn.setAttribute('aria-expanded', 'true');
    setTimeout(() => startSearchInput.focus({ preventScroll: true }), 30);
  }

  function closeStartMenu() {
    if (startMenu.hidden) return;
    startMenu.hidden = true;
    startBtn.classList.remove('active');
    startBtn.setAttribute('aria-expanded', 'false');
  }

  startBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (startMenu.hidden) openStartMenu();
    else closeStartMenu();
  });

  startSearchInput.addEventListener('input', () => filterStartApps(startSearchInput.value));
  startSearchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const firstVisible = [...startAppsEl.querySelectorAll('.start-app')].find((button) => !button.hidden);
      if (firstVisible) launch(firstVisible.dataset.app);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeStartMenu();
      startBtn.focus();
    }
  });

  startAppsEl.addEventListener('click', (event) => {
    const button = event.target.closest('.start-app');
    if (button) launch(button.dataset.app);
  });

  startMenu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-start-action]');
    if (!button) return;
    const action = button.dataset.startAction;
    if (action === 'settings') launch('settings');
    else if (action === 'lock') {
      closeStartMenu();
      onLock?.();
    } else if (action === 'logout') {
      closeStartMenu();
      onLogout?.();
    }
  });

  trayUserBtn.querySelector('.tray-avatar').textContent = avatarLetter;
  trayUserBtn.querySelector('.tray-username').textContent = userName;

  trayMenu.innerHTML = `
    <div class="tray-menu-head">
      <span class="tray-avatar">${escapeHtml(avatarLetter)}</span>
      <div><strong>${escapeHtml(userName)}</strong><small>${escapeHtml(hostName)}</small></div>
    </div>
    <div class="tray-menu-list">
      <button type="button" data-tray-action="settings"><i class="layui-icon layui-icon-set" aria-hidden="true"></i>设置</button>
      <button type="button" data-tray-action="server"><i class="layui-icon layui-icon-engine" aria-hidden="true"></i>服务器信息</button>
      <div class="menu-sep" role="separator"></div>
      <button type="button" data-tray-action="lock"><i class="layui-icon layui-icon-lock" aria-hidden="true"></i>锁定屏幕</button>
      <button type="button" data-tray-action="logout" class="danger"><i class="layui-icon layui-icon-logout" aria-hidden="true"></i>退出登录</button>
    </div>
  `;

  function openTrayMenu() {
    if (locked) return;
    closeStartMenu();
    closeContextMenu();
    trayMenu.hidden = false;
    trayUserBtn.classList.add('active');
    trayUserBtn.setAttribute('aria-expanded', 'true');
  }

  function closeTrayMenu() {
    if (trayMenu.hidden) return;
    trayMenu.hidden = true;
    trayUserBtn.classList.remove('active');
    trayUserBtn.setAttribute('aria-expanded', 'false');
  }

  trayUserBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (trayMenu.hidden) openTrayMenu();
    else closeTrayMenu();
  });

  trayMenu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tray-action]');
    if (!button) return;
    const action = button.dataset.trayAction;
    closeTrayMenu();
    if (action === 'settings') launch('settings');
    else if (action === 'server') launch('server');
    else if (action === 'lock') onLock?.();
    else if (action === 'logout') onLogout?.();
  });

  function showContextMenu(x, y) {
    const items = [
      { action: 'terminal', label: '打开终端', icon: 'layui-icon-console' },
      { action: 'files', label: '打开文件管理', icon: 'layui-icon-folder' },
      { action: 'monitor', label: '系统监视器', icon: 'layui-icon-chart-screen' },
      { separator: true },
      { action: 'server', label: '服务器信息', icon: 'layui-icon-engine' },
      { action: 'settings', label: '更换壁纸与设置', icon: 'layui-icon-set' },
    ];
    contextMenu.innerHTML = items.map((item) => {
      if (item.separator) return '<div class="menu-sep" role="separator"></div>';
      return `<button type="button" data-context-action="${item.action}"><i class="layui-icon ${item.icon}" aria-hidden="true"></i>${escapeHtml(item.label)}</button>`;
    }).join('');
    contextMenu.hidden = false;
    const rect = contextMenu.getBoundingClientRect();
    const left = clamp(x, 6, Math.max(6, window.innerWidth - rect.width - 6));
    const top = clamp(y, 6, Math.max(6, window.innerHeight - rect.height - 6));
    contextMenu.style.left = `${left}px`;
    contextMenu.style.top = `${top}px`;
  }

  function closeContextMenu() {
    if (!contextMenu.hidden) contextMenu.hidden = true;
  }

  desktopArea.addEventListener('contextmenu', (event) => {
    if (locked) return;
    if (event.target.closest('.window')) return;
    event.preventDefault();
    closeStartMenu();
    closeTrayMenu();
    showContextMenu(event.clientX, event.clientY);
  });

  contextMenu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-context-action]');
    if (!button) return;
    const action = button.dataset.contextAction;
    closeContextMenu();
    launch(action);
  });

  desktopArea.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.window') || event.target.closest('.desk-icon')) return;
    for (const icon of desktopIconsEl.querySelectorAll('.desk-icon.selected')) {
      icon.classList.remove('selected');
    }
  });

  trayStatsBtn.addEventListener('click', () => launch('monitor'));
  trayClockBtn.addEventListener('click', () => launch('server'));

  function updateClock() {
    const now = new Date();
    trayTimeEl.textContent = formatClockTime(now);
    trayDateEl.textContent = formatClockDate(now);
    trayClockBtn.title = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${formatClockTime(now, true)}`;
  }
  updateClock();
  const clockTimer = setInterval(updateClock, 1000);

  let trayBusy = false;
  async function updateTrayStats() {
    if (destroyed || locked || document.hidden || trayBusy) return;
    trayBusy = true;
    try {
      const data = await api.system();
      if (destroyed) return;
      const cpuPct = Number(data.cpu?.percent) || 0;
      const memPct = Number(data.memory?.percent) || 0;
      trayCpuEl.textContent = formatPercent(cpuPct);
      trayMemEl.textContent = formatPercent(memPct);
      trayCpuEl.parentElement.classList.toggle('warn', cpuPct >= 70);
      trayCpuEl.parentElement.classList.toggle('danger', cpuPct >= 90);
      trayMemEl.parentElement.classList.toggle('warn', memPct >= 70);
      trayMemEl.parentElement.classList.toggle('danger', memPct >= 90);
      trayStatsBtn.title = `CPU ${formatPercent(cpuPct)} · 内存 ${formatBytes(data.memory?.used)} / ${formatBytes(data.memory?.total)}`;
    } catch {
      /* 静默失败，等待下次轮询 */
    } finally {
      trayBusy = false;
    }
  }
  updateTrayStats();
  const trayTimer = setInterval(updateTrayStats, 5000);

  function handleGlobalPointerDown(event) {
    if (!startMenu.hidden && !startMenu.contains(event.target) && !startBtn.contains(event.target)) {
      closeStartMenu();
    }
    if (!trayMenu.hidden && !trayMenu.contains(event.target) && !trayUserBtn.contains(event.target)) {
      closeTrayMenu();
    }
    if (!contextMenu.hidden && !contextMenu.contains(event.target)) {
      closeContextMenu();
    }
  }

  function handleGlobalKeyDown(event) {
    if (event.key === 'Escape') {
      if (!startMenu.hidden) {
        closeStartMenu();
        startBtn.focus();
      } else if (!trayMenu.hidden) {
        closeTrayMenu();
        trayUserBtn.focus();
      } else if (!contextMenu.hidden) {
        closeContextMenu();
      }
      return;
    }
    if (locked) return;
    if (event.ctrlKey && event.altKey && !event.shiftKey && !event.metaKey) {
      const key = event.key.toLowerCase();
      if (key === 't') {
        event.preventDefault();
        launch('terminal');
      } else if (key === 'l') {
        event.preventDefault();
        closeStartMenu();
        closeTrayMenu();
        closeContextMenu();
        onLock?.();
      }
    }
  }

  document.addEventListener('pointerdown', handleGlobalPointerDown);
  document.addEventListener('keydown', handleGlobalKeyDown);

  window.addEventListener('resize', () => {
    closeContextMenu();
  });

  desktopEl.classList.remove('hidden');

  return {
    wm,
    launch,
    setLocked(next) {
      locked = Boolean(next);
      if (locked) {
        closeStartMenu();
        closeTrayMenu();
        closeContextMenu();
      } else {
        updateTrayStats();
      }
    },
    updateTrayStats,
    destroy() {
      destroyed = true;
      clearInterval(clockTimer);
      clearInterval(trayTimer);
      document.removeEventListener('pointerdown', handleGlobalPointerDown);
      document.removeEventListener('keydown', handleGlobalKeyDown);
      wm.destroyAll();
    },
  };
}
