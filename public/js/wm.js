import { clamp, escapeHtml } from './utils.js';
import { toast } from './ui.js';

export class WindowManager {
  constructor({ layerEl, taskListEl, apps, session }) {
    this.layerEl = layerEl;
    this.taskListEl = taskListEl;
    this.apps = apps;
    this.session = session;
    this.windows = new Map();
    this.zIndex = 100;
    this.seq = 0;
    this.cascade = 0;
    this.activeId = null;
    this.onEmpty = null;
    window.addEventListener('resize', () => this.handleResize());
  }

  launch(appId, args = {}) {
    const app = this.apps[appId];
    if (!app) {
      toast('未找到应用程序', 2);
      return null;
    }
    if (app.singleton) {
      for (const existing of this.windows.values()) {
        if (existing.app.id === appId) {
          this.focusWindow(existing.id);
          if (typeof existing.onRelaunch === 'function') existing.onRelaunch(args);
          return existing;
        }
      }
    }
    return this.createWindow(app, args);
  }

  createWindow(app, args) {
    const id = `win-${++this.seq}`;
    const layerW = this.layerEl.clientWidth || window.innerWidth;
    const layerH = this.layerEl.clientHeight || window.innerHeight;
    const margin = Math.min(18, Math.floor(Math.min(layerW, layerH) * 0.03));
    const defaultSize = app.defaultSize || { width: 900, height: 560 };
    const minSize = app.minSize || { width: 360, height: 240 };

    let width = Math.min(defaultSize.width, Math.max(minSize.width, layerW - margin * 2));
    let height = Math.min(defaultSize.height, Math.max(minSize.height, layerH - margin * 2));
    width = Math.min(width, Math.max(200, layerW - margin * 2));
    height = Math.min(height, Math.max(160, layerH - margin * 2));

    const offset = (this.cascade++ % 7) * 26;
    let left = clamp(Math.round((layerW - width) / 2) - 60 + offset, margin, Math.max(margin, layerW - width - margin));
    let top = clamp(Math.round((layerH - height) / 2) - 30 + offset, margin, Math.max(margin, layerH - height - margin));

    const compact = layerW <= 720 || layerH <= 500;
    const prevRect = { left, top, width, height };

    const el = document.createElement('section');
    el.className = 'window';
    el.id = id;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', app.name);
    el.dataset.app = app.id;

    const color = app.color || '#6ea8ff';
    el.innerHTML = `
      <header class="win-titlebar">
        <div class="win-title">
          <i class="material-icons" style="color:${color}" aria-hidden="true">${app.icon}</i>
          <span class="win-title-text">${escapeHtml(app.name)}</span>
        </div>
        <div class="win-actions">
          <button type="button" class="win-btn win-min" title="最小化" aria-label="最小化"><i class="material-icons">remove</i></button>
          <button type="button" class="win-btn win-max" title="最大化" aria-label="最大化"><i class="material-icons">fullscreen</i></button>
          <button type="button" class="win-btn win-close" title="关闭" aria-label="关闭"><i class="material-icons">close</i></button>
        </div>
      </header>
      <div class="win-body"></div>
    `;

    const titlebar = el.querySelector('.win-titlebar');
    const titleText = el.querySelector('.win-title-text');
    const bodyEl = el.querySelector('.win-body');
    const minBtn = el.querySelector('.win-min');
    const maxBtn = el.querySelector('.win-max');
    const closeBtn = el.querySelector('.win-close');

    const taskEl = document.createElement('button');
    taskEl.type = 'button';
    taskEl.className = 'task-item';
    taskEl.dataset.winId = id;
    taskEl.title = app.name;
    taskEl.innerHTML = `
      <i class="material-icons" style="color:${color}" aria-hidden="true">${app.icon}</i>
      <span class="task-label">${escapeHtml(app.name)}</span>
      <span class="task-dot" aria-hidden="true"></span>
    `;

    const win = {
      id,
      app,
      el,
      bodyEl,
      taskEl,
      titlebar,
      titleText,
      minBtn,
      maxBtn,
      closeBtn,
      args,
      title: app.name,
      minimized: false,
      maximized: false,
      prevRect,
      beforeClose: null,
      cleanupFns: [],
      focusFns: [],
      appCleanup: null,
      onRelaunch: null,
      closing: false,
    };

    const ctx = {
      winId: id,
      args,
      session: this.session,
      launch: (appId, nextArgs) => this.launch(appId, nextArgs),
      setTitle: (title) => this.setTitle(id, title),
      onBeforeClose: (fn) => {
        if (typeof fn === 'function') win.beforeClose = fn;
      },
      onClose: (fn) => {
        if (typeof fn === 'function') win.cleanupFns.push(fn);
      },
      onFocus: (fn) => {
        if (typeof fn === 'function') win.focusFns.push(fn);
      },
      onRelaunch: (fn) => {
        if (typeof fn === 'function') win.onRelaunch = fn;
      },
      refreshWindow: () => this.setTitle(id, win.title),
    };

    if (compact) {
      win.maximized = true;
      el.classList.add('maximized');
      const _i1 = win.maxBtn.querySelector('i'); _i1.className = 'material-icons'; _i1.textContent = 'fullscreen_exit';
      win.maxBtn.title = '还原';
      win.maxBtn.setAttribute('aria-label', '还原');
    } else {
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
    }

    this.windows.set(id, win);
    this.layerEl.appendChild(el);
    this.taskListEl.appendChild(taskEl);

    this.bindWindowEvents(win, minSize);

    if (typeof app.mount === 'function') {
      try {
        const cleanup = app.mount(win.bodyEl, ctx);
        if (typeof cleanup === 'function') {
          win.appCleanup = cleanup;
        } else if (cleanup && typeof cleanup.destroy === 'function') {
          win.appCleanup = () => cleanup.destroy();
        }
      } catch (error) {
        console.error(`[WebDE] 挂载应用 ${app.id} 失败:`, error);
        bodyEl.innerHTML = '<div class="app-error"><i class="material-icons">sentiment_dissatisfied</i><p>应用加载失败</p></div>';
        toast(error?.message || '应用加载失败', 2);
      }
    }

    this.focusWindow(id);
    return win;
  }

  bindWindowEvents(win, minSize) {
    const { el, titlebar, minBtn, maxBtn, closeBtn, taskEl, id } = win;

    el.addEventListener('pointerdown', () => this.focusWindow(id));

    minBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.minimizeWindow(id);
    });
    maxBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.toggleMaximize(id);
    });
    closeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.closeWindow(id);
    });
    taskEl.addEventListener('click', () => this.toggleTask(id));

    titlebar.addEventListener('dblclick', (event) => {
      if (event.target.closest('button')) return;
      this.toggleMaximize(id);
    });

    titlebar.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button') || win.maximized) return;
      event.preventDefault();
      this.focusWindow(id);

      const startX = event.clientX;
      const startY = event.clientY;
      const origLeft = el.offsetLeft;
      const origTop = el.offsetTop;
      const layerW = this.layerEl.clientWidth;
      const layerH = this.layerEl.clientHeight;
      const winW = el.offsetWidth;

      const onMove = (moveEvent) => {
        const nextLeft = clamp(origLeft + moveEvent.clientX - startX, -(winW - 120), layerW - 72);
        const nextTop = clamp(origTop + moveEvent.clientY - startY, 0, Math.max(0, layerH - 40));
        el.style.left = `${nextLeft}px`;
        el.style.top = `${nextTop}px`;
      };
      const onEnd = () => {
        titlebar.removeEventListener('pointermove', onMove);
        titlebar.removeEventListener('pointerup', onEnd);
        titlebar.removeEventListener('pointercancel', onEnd);
      };

      try {
        titlebar.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      titlebar.addEventListener('pointermove', onMove);
      titlebar.addEventListener('pointerup', onEnd);
      titlebar.addEventListener('pointercancel', onEnd);
    });

    const handleDirs = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
    for (const dir of handleDirs) {
      const handle = document.createElement('div');
      handle.className = `resize-handle resize-${dir}`;
      handle.dataset.dir = dir;
      el.appendChild(handle);

      handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || win.maximized) return;
        event.preventDefault();
        event.stopPropagation();
        this.focusWindow(id);

        const start = {
          x: event.clientX,
          y: event.clientY,
          left: el.offsetLeft,
          top: el.offsetTop,
          width: el.offsetWidth,
          height: el.offsetHeight,
        };
        const layerW = this.layerEl.clientWidth;
        const layerH = this.layerEl.clientHeight;
        const minW = minSize.width;
        const minH = minSize.height;

        const onMove = (moveEvent) => {
          const dx = moveEvent.clientX - start.x;
          const dy = moveEvent.clientY - start.y;
          let left = start.left;
          let top = start.top;
          let width = start.width;
          let height = start.height;

          if (dir.includes('e')) {
            width = clamp(start.width + dx, minW, Math.max(minW, layerW - start.left));
          }
          if (dir.includes('s')) {
            height = clamp(start.height + dy, minH, Math.max(minH, layerH - start.top));
          }
          if (dir.includes('w')) {
            const right = start.left + start.width;
            const nextWidth = clamp(start.width - dx, minW, Math.max(minW, right));
            left = right - nextWidth;
            width = nextWidth;
          }
          if (dir.includes('n')) {
            const bottom = start.top + start.height;
            const nextHeight = clamp(start.height - dy, minH, Math.max(minH, bottom));
            top = bottom - nextHeight;
            height = nextHeight;
          }

          el.style.left = `${left}px`;
          el.style.top = `${top}px`;
          el.style.width = `${width}px`;
          el.style.height = `${height}px`;
        };
        const onEnd = () => {
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onEnd);
          handle.removeEventListener('pointercancel', onEnd);
        };

        try {
          handle.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onEnd);
        handle.addEventListener('pointercancel', onEnd);
      });
    }
  }

  setTitle(id, title) {
    const win = this.windows.get(id);
    if (!win) return;
    const next = String(title || win.app.name);
    win.title = next;
    win.titleText.textContent = next;
    win.taskEl.querySelector('.task-label').textContent = next;
    win.taskEl.title = next;
    win.el.setAttribute('aria-label', next);
  }

  focusWindow(id) {
    const win = this.windows.get(id);
    if (!win) return;
    const wasMinimized = win.minimized;
    if (win.minimized) {
      win.minimized = false;
      win.el.classList.remove('minimized');
    }
    const changed = this.activeId !== id || wasMinimized;
    this.activeId = id;
    this.zIndex += 1;
    win.el.style.zIndex = String(this.zIndex);

    for (const item of this.windows.values()) {
      const active = item.id === id;
      item.el.classList.toggle('active', active);
      item.taskEl.classList.toggle('active', active && !item.minimized);
      item.taskEl.classList.toggle('minimized', item.minimized);
      item.el.setAttribute('aria-hidden', item.minimized ? 'true' : 'false');
    }

    if (changed) {
      for (const fn of win.focusFns) {
        try {
          fn();
        } catch {
          /* ignore */
        }
      }
    }
  }

  minimizeWindow(id) {
    const win = this.windows.get(id);
    if (!win || win.minimized) return;
    win.minimized = true;
    win.el.classList.add('minimized');
    win.el.classList.remove('active');
    win.taskEl.classList.remove('active');
    win.taskEl.classList.add('minimized');
    if (this.activeId === id) {
      this.activeId = null;
      const next = this.topWindow();
      if (next) this.focusWindow(next.id);
    }
  }

  topWindow() {
    let top = null;
    for (const win of this.windows.values()) {
      if (win.minimized) continue;
      if (!top || Number(win.el.style.zIndex || 0) > Number(top.el.style.zIndex || 0)) top = win;
    }
    return top;
  }

  toggleTask(id) {
    const win = this.windows.get(id);
    if (!win) return;
    if (win.minimized) {
      this.focusWindow(id);
    } else if (this.activeId === id) {
      this.minimizeWindow(id);
    } else {
      this.focusWindow(id);
    }
  }

  toggleMaximize(id) {
    const win = this.windows.get(id);
    if (!win) return;
    const icon = win.maxBtn.querySelector('i');
    if (win.maximized) {
      win.maximized = false;
      win.el.classList.remove('maximized');
      const rect = win.prevRect || { left: 24, top: 24, width: 900, height: 560 };
      const layerW = this.layerEl.clientWidth;
      const layerH = this.layerEl.clientHeight;
      const width = Math.min(rect.width, layerW);
      const height = Math.min(rect.height, layerH);
      win.el.style.left = `${clamp(rect.left, 0, Math.max(0, layerW - width))}px`;
      win.el.style.top = `${clamp(rect.top, 0, Math.max(0, layerH - height))}px`;
      win.el.style.width = `${width}px`;
      win.el.style.height = `${height}px`;
      icon.className = 'material-icons'; icon.textContent = 'fullscreen';
      win.maxBtn.title = '最大化';
      win.maxBtn.setAttribute('aria-label', '最大化');
    } else {
      win.prevRect = {
        left: win.el.offsetLeft,
        top: win.el.offsetTop,
        width: win.el.offsetWidth,
        height: win.el.offsetHeight,
      };
      win.maximized = true;
      win.el.classList.add('maximized');
      icon.className = 'material-icons'; icon.textContent = 'fullscreen_exit';
      win.maxBtn.title = '还原';
      win.maxBtn.setAttribute('aria-label', '还原');
    }
    this.focusWindow(id);
  }

  async closeWindow(id, { skipConfirm = false } = {}) {
    const win = this.windows.get(id);
    if (!win || win.closing) return;
    win.closing = true;
    if (!skipConfirm && typeof win.beforeClose === 'function') {
      try {
        const allow = await win.beforeClose();
        if (allow === false) {
          win.closing = false;
          return;
        }
      } catch {
        win.closing = false;
        return;
      }
    }
    this.cleanupWindow(win);
  }

  cleanupWindow(win) {
    for (const fn of win.cleanupFns) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
    if (typeof win.appCleanup === 'function') {
      try {
        win.appCleanup();
      } catch {
        /* ignore */
      }
    }
    win.el.remove();
    win.taskEl.remove();
    this.windows.delete(win.id);
    if (this.activeId === win.id) {
      this.activeId = null;
      const next = this.topWindow();
      if (next) this.focusWindow(next.id);
    }
    if (this.windows.size === 0 && typeof this.onEmpty === 'function') {
      this.onEmpty();
    }
  }

  destroyAll() {
    for (const win of [...this.windows.values()]) {
      for (const fn of win.cleanupFns) {
        try {
          fn();
        } catch {
          /* ignore */
        }
      }
      win.el.remove();
      win.taskEl.remove();
    }
    this.windows.clear();
    this.activeId = null;
    this.cascade = 0;
  }

  handleResize() {
    const layerW = this.layerEl.clientWidth;
    const layerH = this.layerEl.clientHeight;
    for (const win of this.windows.values()) {
      if (win.maximized) continue;
      const el = win.el;
      let width = Math.min(el.offsetWidth, layerW);
      let height = Math.min(el.offsetHeight, layerH);
      const maxLeft = Math.max(0, layerW - Math.min(120, width));
      const maxTop = Math.max(0, layerH - 40);
      const left = clamp(el.offsetLeft, 0, maxLeft);
      const top = clamp(el.offsetTop, 0, maxTop);
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
    }
  }
}
