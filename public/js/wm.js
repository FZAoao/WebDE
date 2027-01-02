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
    this.snapPreviewEl = document.createElement('div');
    this.snapPreviewEl.className = 'window-snap-preview';
    this.snapPreviewEl.setAttribute('aria-hidden', 'true');
    this.layerEl.appendChild(this.snapPreviewEl);
    this._onResize = () => this.handleResize();
    window.addEventListener('resize', this._onResize);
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

    const color = app.color || '#4285F4';
    el.innerHTML = `
      <header class="win-titlebar">
        <div class="win-title">
          <span class="material-symbols-rounded win-app-icon" style="color:${color}" aria-hidden="true">${app.icon}</span>
          <span class="win-title-text">${escapeHtml(app.name)}</span>
        </div>
        <div class="win-actions">
          <button type="button" class="win-btn win-min" title="最小化" aria-label="最小化"><span class="material-symbols-rounded">remove</span></button>
          <button type="button" class="win-btn win-max" title="最大化" aria-label="最大化"><span class="material-symbols-rounded">open_in_full</span></button>
          <button type="button" class="win-btn win-close" title="关闭" aria-label="关闭"><span class="material-symbols-rounded">close</span></button>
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
      <span class="material-symbols-rounded" style="color:${color}" aria-hidden="true">${app.icon}</span>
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
      snapPosition: null,
      prevRect,
      beforeClose: null,
      cleanupFns: [],
      focusFns: [],
      appCleanup: null,
      onRelaunch: null,
      closing: false,
      _minTimer: null,
      _morphTimer: null,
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
      const iconEl = win.maxBtn.querySelector('.material-symbols-rounded');
      iconEl.textContent = 'close_fullscreen';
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
        bodyEl.innerHTML = '<div class="app-error"><span class="material-symbols-rounded">sentiment_dissatisfied</span><p>应用加载失败</p></div>';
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
      el.classList.remove('window-morphing');

      const startX = event.clientX;
      const startY = event.clientY;
      const restoreRect = win.snapPosition
        ? { ...win.prevRect }
        : {
          left: el.offsetLeft,
          top: el.offsetTop,
          width: el.offsetWidth,
          height: el.offsetHeight,
        };
      if (win.snapPosition) {
        const layerRect = this.layerEl.getBoundingClientRect();
        const left = clamp(event.clientX - layerRect.left - restoreRect.width / 2, 0, Math.max(0, this.layerEl.clientWidth - restoreRect.width));
        const top = clamp(event.clientY - layerRect.top - titlebar.offsetHeight / 2, 0, Math.max(0, this.layerEl.clientHeight - restoreRect.height));
        el.classList.remove('window-snapped', 'snap-left', 'snap-right', 'snap-top');
        win.snapPosition = null;
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
        el.style.width = `${restoreRect.width}px`;
        el.style.height = `${restoreRect.height}px`;
      }
      const origLeft = el.offsetLeft;
      const origTop = el.offsetTop;
      const layerW = this.layerEl.clientWidth;
      const layerH = this.layerEl.clientHeight;
      const winW = el.offsetWidth;
      let snapTarget = null;
      let topEnteredAt = 0;
      let topTimer = null;

      el.classList.add('is-dragging');
      let rafId = 0;
      let latestX = startX;
      let latestY = startY;

      const updateSnapTarget = (target) => {
        if (target === snapTarget) return;
        clearTimeout(topTimer);
        snapTarget = target;
        topEnteredAt = target === 'top' ? performance.now() : 0;
        if (target === 'top') {
          this.showSnapPreview('maximize');
          topTimer = setTimeout(() => {
            if (snapTarget === 'top') this.showSnapPreview('top');
          }, 2000);
        } else if (target) {
          this.showSnapPreview(target);
        } else {
          this.hideSnapPreview();
        }
      };

      const applyMove = () => {
        rafId = 0;
        const nextLeft = clamp(origLeft + latestX - startX, -(winW - 120), layerW - 72);
        const nextTop = clamp(origTop + latestY - startY, 0, Math.max(0, layerH - 40));
        el.style.left = `${nextLeft}px`;
        el.style.top = `${nextTop}px`;

        const layerRect = this.layerEl.getBoundingClientRect();
        const pointerX = latestX - layerRect.left;
        const pointerY = latestY - layerRect.top;
        let target = null;
        if (pointerY <= 18) {
          target = 'top';
        } else if (pointerX <= 18) {
          target = 'left';
        } else if (pointerX >= layerW - 18) {
          target = 'right';
        }
        updateSnapTarget(target);
      };
      const onMove = (moveEvent) => {
        latestX = moveEvent.clientX;
        latestY = moveEvent.clientY;
        if (!rafId) rafId = requestAnimationFrame(applyMove);
      };
      const onEnd = (endEvent) => {
        clearTimeout(topTimer);
        if (rafId) {
          cancelAnimationFrame(rafId);
          applyMove();
        }
        el.classList.remove('is-dragging');
        titlebar.removeEventListener('pointermove', onMove);
        titlebar.removeEventListener('pointerup', onEnd);
        titlebar.removeEventListener('pointercancel', onEnd);
        this.hideSnapPreview();

        if (endEvent.type === 'pointercancel') return;
        if (snapTarget === 'left' || snapTarget === 'right') {
          this.snapWindow(win, snapTarget, restoreRect);
        } else if (snapTarget === 'top') {
          if (performance.now() - topEnteredAt >= 2000) {
            this.snapWindow(win, 'top', restoreRect);
          } else {
            this.toggleMaximize(id);
            win.prevRect = restoreRect;
          }
        }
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
        el.classList.remove('window-morphing');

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

        let rafId = 0;
        let latestX = start.x;
        let latestY = start.y;

        const applyResize = () => {
          rafId = 0;
          const dx = latestX - start.x;
          const dy = latestY - start.y;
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
        const onMove = (moveEvent) => {
          latestX = moveEvent.clientX;
          latestY = moveEvent.clientY;
          if (!rafId) rafId = requestAnimationFrame(applyResize);
        };
        const onEnd = () => {
          if (rafId) {
            cancelAnimationFrame(rafId);
            applyResize();
          }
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
    if (!win || win.closing) return;
    const wasMinimized = win.minimized;
    if (win.minimized) {
      clearTimeout(win._minTimer);
      win.minimized = false;
      win.el.classList.remove('minimized', 'window-minimizing');
      win.el.classList.add('window-restoring');
      setTimeout(() => win.el.classList.remove('window-restoring'), 260);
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
    if (!win || win.minimized || win.closing) return;
    win.minimized = true;
    win.el.classList.remove('active', 'window-restoring');
    win.el.classList.add('window-minimizing');
    win.taskEl.classList.remove('active');
    win.taskEl.classList.add('minimized');

    clearTimeout(win._minTimer);
    win._minTimer = setTimeout(() => {
      if (win.minimized) {
        win.el.classList.add('minimized');
        win.el.classList.remove('window-minimizing');
        win.el.setAttribute('aria-hidden', 'true');
      }
    }, 190);

    if (this.activeId === id) {
      this.activeId = null;
      const next = this.topWindow();
      if (next) this.focusWindow(next.id);
    }
  }

  topWindow() {
    let top = null;
    for (const win of this.windows.values()) {
      if (win.minimized || win.closing) continue;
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
    if (!win || win.closing) return;
    const icon = win.maxBtn.querySelector('.material-symbols-rounded');

    clearTimeout(win._morphTimer);
    win.el.classList.add('window-morphing');
    win._morphTimer = setTimeout(() => win.el.classList.remove('window-morphing'), 300);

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
      icon.textContent = 'open_in_full';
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
      icon.textContent = 'close_fullscreen';
      win.maxBtn.title = '还原';
      win.maxBtn.setAttribute('aria-label', '还原');
    }
    this.focusWindow(id);
  }

  snapRect(position) {
    const layerW = this.layerEl.clientWidth;
    const layerH = this.layerEl.clientHeight;
    const halfWidth = Math.floor(layerW / 2);
    if (position === 'left') {
      return { left: 0, top: 0, width: halfWidth, height: layerH };
    }
    if (position === 'right') {
      return { left: halfWidth, top: 0, width: layerW - halfWidth, height: layerH };
    }
    return { left: 0, top: 0, width: layerW, height: Math.floor(layerH / 2) };
  }

  showSnapPreview(position) {
    const rect = this.snapRect(position);
    this.snapPreviewEl.style.left = `${rect.left}px`;
    this.snapPreviewEl.style.top = `${rect.top}px`;
    this.snapPreviewEl.style.width = `${rect.width}px`;
    this.snapPreviewEl.style.height = `${rect.height}px`;
    this.snapPreviewEl.classList.add('is-visible');
  }

  hideSnapPreview() {
    this.snapPreviewEl.classList.remove('is-visible');
  }

  snapWindow(win, position, restoreRect) {
    const rect = this.snapRect(position);
    win.prevRect = restoreRect;
    win.snapPosition = position;
    win.maximized = false;
    win.el.classList.remove('maximized', 'window-snapped', 'snap-left', 'snap-right', 'snap-top');
    win.el.classList.add('window-snapped', `snap-${position}`);
    win.el.style.left = `${rect.left}px`;
    win.el.style.top = `${rect.top}px`;
    win.el.style.width = `${rect.width}px`;
    win.el.style.height = `${rect.height}px`;
    const icon = win.maxBtn.querySelector('.material-symbols-rounded');
    icon.textContent = 'open_in_full';
    win.maxBtn.title = '最大化';
    win.maxBtn.setAttribute('aria-label', '最大化');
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

    if (this.activeId === win.id) {
      this.activeId = null;
      const next = this.topWindow();
      if (next) this.focusWindow(next.id);
    }

    win.taskEl.classList.add('is-leaving');
    if (win.minimized) {
      this.cleanupWindow(win);
      return;
    }

    win.el.classList.add('window-closing');
    setTimeout(() => this.cleanupWindow(win), 185);
  }

  cleanupWindow(win) {
    clearTimeout(win._minTimer);
    clearTimeout(win._morphTimer);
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
    this.hideSnapPreview();
    window.removeEventListener('resize', this._onResize);
    for (const win of [...this.windows.values()]) {
      clearTimeout(win._minTimer);
      clearTimeout(win._morphTimer);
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
      if (win.snapPosition) {
        const rect = this.snapRect(win.snapPosition);
        el.style.left = `${rect.left}px`;
        el.style.top = `${rect.top}px`;
        el.style.width = `${rect.width}px`;
        el.style.height = `${rect.height}px`;
        continue;
      }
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
