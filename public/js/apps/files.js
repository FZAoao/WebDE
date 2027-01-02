import { api, fileToBase64 } from '../api.js';
import { toast, confirmDialog, promptDialog, infoDialog, loading, closeLoading, updateLoading } from '../ui.js';
import {
  escapeHtml,
  joinPath,
  dirname,
  normalizePath,
  basename,
  isWithin,
  formatBytes,
  formatDateTime,
  fileVisual,
  isImageFile,
  isProbablyText,
  extOf,
  errorMessage,
} from '../utils.js';

function mount(container, ctx) {
  const session = ctx.session || {};
  const root = session.root || '/';
  const home = session.home || root;
  const requested = ctx.args?.path;
  let cwd = normalizePath(requested && isWithin(root, requested) ? requested : root);
  let parentPath = null;
  let entries = [];
  let history = [cwd];
  let histIndex = 0;
  let showHidden = true;
  let filterText = '';
  let requestSeq = 0;
  let destroyed = false;

  const shortcutCandidates = [
    { label: '根目录', path: root, icon: 'home' },
    { label: home === root ? '主目录' : `~ ${basename(home)}`, path: home, icon: 'person' },
    { label: 'etc', path: joinPath(root, 'etc'), icon: 'settings' },
    { label: 'var/log', path: joinPath(root, 'var/log'), icon: 'article' },
    { label: 'tmp', path: joinPath(root, 'tmp'), icon: 'insert_drive_file' },
    { label: 'home', path: joinPath(root, 'home'), icon: 'group' },
    { label: 'opt', path: joinPath(root, 'opt'), icon: 'deployed_code' },
  ];
  const shortcuts = [];
  for (const item of shortcutCandidates) {
    if (!isWithin(root, item.path)) continue;
    if (shortcuts.some((existing) => existing.path === item.path)) continue;
    shortcuts.push(item);
  }

  container.innerHTML = `
    <div class="files-app">
      <aside class="fm-sidebar" aria-label="快捷位置">
        <div class="fm-sidebar-title">位置</div>
        <div class="fm-shortcuts">
          ${shortcuts.map((item) => `
            <button type="button" class="fm-shortcut" data-path="${escapeHtml(item.path)}" title="${escapeHtml(item.path)}">
              <span class="material-symbols-rounded" aria-hidden="true">${item.icon}</span>
              <span>${escapeHtml(item.label)}</span>
            </button>
          `).join('')}
        </div>
      </aside>
      <section class="fm-main">
        <div class="fm-toolbar">
          <div class="fm-nav">
            <button type="button" class="icon-btn" data-action="back" title="后退" aria-label="后退"><span class="material-symbols-rounded">arrow_back</span></button>
            <button type="button" class="icon-btn" data-action="forward" title="前进" aria-label="前进"><span class="material-symbols-rounded">arrow_forward</span></button>
            <button type="button" class="icon-btn" data-action="up" title="上一级" aria-label="上一级"><span class="material-symbols-rounded">arrow_upward</span></button>
            <button type="button" class="icon-btn" data-action="refresh" title="刷新" aria-label="刷新"><span class="material-symbols-rounded">refresh</span></button>
          </div>
          <div class="fm-pathbar">
            <span class="material-symbols-rounded fm-path-icon" aria-hidden="true">folder_open</span>
            <div class="fm-breadcrumb" role="navigation" aria-label="当前路径"></div>
            <button type="button" class="icon-btn fm-goto" data-action="goto" title="跳转到路径" aria-label="跳转到路径"><span class="material-symbols-rounded">edit</span></button>
          </div>
          <label class="fm-search">
            <span class="material-symbols-rounded" aria-hidden="true">search</span>
            <input class="fm-filter" type="search" placeholder="过滤当前目录" autocomplete="off" spellcheck="false" aria-label="过滤当前目录">
          </label>
          <div class="fm-actions">
            <button type="button" class="icon-btn" data-action="hidden" title="隐藏以点开头的文件" aria-label="切换隐藏文件" aria-pressed="true"><span class="material-symbols-rounded">visibility</span></button>
            <button type="button" class="icon-btn" data-action="new-folder" title="新建文件夹" aria-label="新建文件夹"><span class="material-symbols-rounded">create_new_folder</span></button>
            <button type="button" class="icon-btn" data-action="new-file" title="新建文件" aria-label="新建文件"><span class="material-symbols-rounded">note_add</span></button>
            <button type="button" class="icon-btn" data-action="upload" title="上传文件" aria-label="上传文件"><span class="material-symbols-rounded">upload</span></button>
            <button type="button" class="icon-btn fm-archive-btn" data-action="archive" title="将选中的项目打包下载为 ZIP（未选中时打包当前目录）" aria-label="打包下载"><span class="material-symbols-rounded">folder_zip</span></button>
            <button type="button" class="icon-btn" data-action="terminal" title="在终端中打开" aria-label="在终端中打开"><span class="material-symbols-rounded">terminal</span></button>
          </div>
        </div>
        <div class="fm-table-head" aria-hidden="true">
          <span class="fm-col-name">名称</span>
          <span class="fm-col-size">大小</span>
          <span class="fm-col-time">修改时间</span>
          <span class="fm-col-mode">权限</span>
          <span class="fm-col-actions">操作</span>
        </div>
        <div class="fm-list" tabindex="0" role="listbox" aria-label="文件列表"></div>
        <div class="fm-drop" aria-hidden="true">
          <span class="material-symbols-rounded">upload_file</span>
          <span>松开鼠标上传文件到当前目录</span>
        </div>
        <footer class="fm-status">
          <span class="fm-count"></span>
          <span class="fm-path-status"></span>
        </footer>
        <input type="file" class="fm-file-input" multiple hidden>
      </section>
    </div>
  `;

  const appEl = container.querySelector('.files-app');
  const listEl = container.querySelector('.fm-list');
  const breadcrumbEl = container.querySelector('.fm-breadcrumb');
  const shortcutsEl = container.querySelector('.fm-shortcuts');
  const countEl = container.querySelector('.fm-count');
  const pathStatusEl = container.querySelector('.fm-path-status');
  const filterEl = container.querySelector('.fm-filter');
  const fileInputEl = container.querySelector('.fm-file-input');
  const backBtn = container.querySelector('[data-action="back"]');
  const forwardBtn = container.querySelector('[data-action="forward"]');
  const upBtn = container.querySelector('[data-action="up"]');
  const refreshBtn = container.querySelector('[data-action="refresh"]');
  const hiddenBtn = container.querySelector('[data-action="hidden"]');
  const archiveBtn = container.querySelector('.fm-archive-btn');

  let lastVisibleEntries = [];
  let lastAnchorName = null;
  const dirSizes = new Map();
  const sizeRequests = new Map();
  const sizeQueue = [];
  const MAX_SIZE_CONCURRENCY = 3;
  let sizeController = new AbortController();
  let archiveBusy = false;

  function selectedNames() {
    return new Set(
      [...listEl.querySelectorAll('.fm-row.selected')].map((row) => row.dataset.name),
    );
  }

  function formatDirSize(entry) {
    const cached = dirSizes.get(entry.path);
    if (!cached) return '计算中…';
    if (cached.error) return '—';
    return `${cached.truncated ? '≥ ' : ''}${formatBytes(cached.size)}`;
  }

  // 限制并发的目录大小计算：避免大目录一次性发出数百个请求压垮服务端
  function pumpSizeQueue() {
    while (!destroyed && sizeRequests.size < MAX_SIZE_CONCURRENCY && sizeQueue.length > 0) {
      const entryPath = sizeQueue.shift();
      if (dirSizes.has(entryPath) || sizeRequests.has(entryPath)) continue;
      const { signal } = sizeController;
      sizeRequests.set(entryPath, true);
      api.dirSize(entryPath, { signal })
        .then((data) => {
          dirSizes.set(entryPath, { size: data?.size || 0, truncated: Boolean(data?.truncated) });
        })
        .catch((error) => {
          if (error?.name !== 'AbortError') dirSizes.set(entryPath, { error: true });
        })
        .finally(() => {
          sizeRequests.delete(entryPath);
          if (destroyed || signal.aborted) return;
          updateSizeCells(entryPath);
          pumpSizeQueue();
        });
    }
  }

  function cancelDirSizes() {
    sizeQueue.length = 0;
    sizeController.abort();
    sizeController = new AbortController();
    sizeRequests.clear();
  }

  function requestDirSizes(targetEntries) {
    for (const entry of targetEntries) {
      if (!entry.isDir || entry.broken) continue;
      if (dirSizes.has(entry.path) || sizeRequests.has(entry.path) || sizeQueue.includes(entry.path)) continue;
      sizeQueue.push(entry.path);
    }
    pumpSizeQueue();
  }

  function updateSizeCells(pathValue) {
    const entry = entries.find((item) => item.path === pathValue);
    if (!entry) return;
    const row = listEl.querySelector(`.fm-row[data-name="${CSS.escape(entry.name)}"]`);
    const sizeCell = row?.querySelector('.fm-col-size');
    if (sizeCell) sizeCell.textContent = formatDirSize(entry);
  }

  function updateNavState() {
    backBtn.disabled = histIndex <= 0;
    forwardBtn.disabled = histIndex >= history.length - 1;
    upBtn.disabled = !parentPath || !isWithin(root, parentPath);
  }

  function updateSidebarActive() {
    for (const btn of shortcutsEl.querySelectorAll('.fm-shortcut')) {
      btn.classList.toggle('active', btn.dataset.path === cwd);
    }
  }

  function renderBreadcrumb() {
    const crumbs = [{ label: root === '/' ? '/' : '根目录', path: root }];
    let relative = '';
    if (cwd !== root) {
      relative = root === '/' ? cwd.slice(1) : cwd.startsWith(`${root}/`) ? cwd.slice(root.length + 1) : '';
    }
    let acc = root;
    for (const part of relative.split('/').filter(Boolean)) {
      acc = joinPath(acc, part);
      crumbs.push({ label: part, path: acc });
    }
    breadcrumbEl.innerHTML = crumbs.map((crumb, index) => {
      const separator = index < crumbs.length - 1 ? '<span class="fm-crumb-sep" aria-hidden="true">/</span>' : '';
      return `<button type="button" class="fm-crumb" data-path="${escapeHtml(crumb.path)}">${escapeHtml(crumb.label)}</button>${separator}`;
    }).join('');
  }

  function visibleEntries() {
    const query = filterText.trim().toLowerCase();
    return entries.filter((entry) => {
      if (!showHidden && entry.name.startsWith('.')) return false;
      if (query && !entry.name.toLowerCase().includes(query)) return false;
      return true;
    });
  }

  function renderList() {
    const visible = visibleEntries();
    lastVisibleEntries = visible;
    if (visible.length === 0) {
      listEl.innerHTML = `
        <div class="fm-empty">
          <span class="material-symbols-rounded">${entries.length ? 'search' : 'folder_open'}</span>
          <p>${entries.length ? '没有匹配的项目' : '此目录为空'}</p>
        </div>
      `;
    } else {
      listEl.innerHTML = visible.map((entry) => {
        const visual = fileVisual(entry);
        const openIcon = entry.isDir ? 'arrow_forward' : isImageFile(entry.name) ? 'visibility' : 'edit';
        const openTitle = entry.isDir ? '打开' : isImageFile(entry.name) ? '预览图片' : isProbablyText(entry.name) ? '用编辑器打开' : '下载';
        const downloadButton = entry.isDir ? '' : `
          <button type="button" class="row-btn" data-row-action="download" title="下载" aria-label="下载 ${escapeHtml(entry.name)}">
            <span class="material-symbols-rounded">download</span>
          </button>
        `;
        const linkMark = entry.isSymlink ? `<span class="material-symbols-rounded fm-link-mark" title="符号链接${entry.broken ? '（目标不存在）' : ''}">link</span>` : '';
        const sizeText = entry.isDir ? (entry.broken ? '—' : formatDirSize(entry)) : formatBytes(entry.size);
        return `
          <div class="fm-row${entry.broken ? ' broken' : ''}" data-name="${escapeHtml(entry.name)}" tabindex="0" role="option" aria-selected="false">
            <span class="fm-col-name">
              <span class="material-symbols-rounded fm-file-icon ${visual.cls}" aria-hidden="true">${visual.icon}</span>
              <span class="fm-name">${escapeHtml(entry.name)}</span>
              ${linkMark}
            </span>
            <span class="fm-col-size">${sizeText}</span>
            <span class="fm-col-time">${formatDateTime(entry.mtimeMs)}</span>
            <span class="fm-col-mode">${escapeHtml(entry.mode || '-')}</span>
            <span class="fm-col-actions">
              <button type="button" class="row-btn" data-row-action="open" title="${openTitle}" aria-label="${openTitle} ${escapeHtml(entry.name)}">
                <span class="material-symbols-rounded">${openIcon}</span>
              </button>
              ${downloadButton}
              <button type="button" class="row-btn" data-row-action="rename" title="重命名" aria-label="重命名 ${escapeHtml(entry.name)}">
                <span class="material-symbols-rounded">edit</span>
              </button>
              <button type="button" class="row-btn danger" data-row-action="delete" title="删除" aria-label="删除 ${escapeHtml(entry.name)}">
                <span class="material-symbols-rounded">delete</span>
              </button>
            </span>
          </div>
        `;
      }).join('');
    }
    requestDirSizes(visible);
    const total = entries.length;
    countEl.textContent = `共 ${total} 项${visible.length !== total ? `，显示 ${visible.length} 项` : ''}`;
    pathStatusEl.textContent = cwd;
    updateNavState();
    updateSidebarActive();
  }

  /**
   * Update selection. `mode` is 'single' (default), 'toggle' (Ctrl/Cmd-click)
   * or 'range' (Shift-click). Selection state lives in the DOM (`.selected`),
   * so selection survives re-renders without extra bookkeeping.
   */
  function selectRow(row, mode = 'single') {
    if (!row) {
      for (const item of listEl.querySelectorAll('.fm-row')) {
        item.classList.remove('selected');
        item.setAttribute('aria-selected', 'false');
      }
      return;
    }
    const name = row.dataset.name;
    if (mode === 'toggle') {
      const next = !row.classList.contains('selected');
      row.classList.toggle('selected', next);
      row.setAttribute('aria-selected', next ? 'true' : 'false');
      if (next) lastAnchorName = name;
      return;
    }
    if (mode === 'range' && lastAnchorName) {
      const names = lastVisibleEntries.map((entry) => entry.name);
      const from = names.indexOf(lastAnchorName);
      const to = names.indexOf(name);
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from];
        const range = new Set(names.slice(start, end + 1));
        for (const item of listEl.querySelectorAll('.fm-row')) {
          const on = range.has(item.dataset.name);
          item.classList.toggle('selected', on);
          item.setAttribute('aria-selected', on ? 'true' : 'false');
        }
        return;
      }
    }
    for (const item of listEl.querySelectorAll('.fm-row')) {
      const on = item.dataset.name === name;
      item.classList.toggle('selected', on);
      item.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    lastAnchorName = name;
  }

  function setSelected(name) {
    selectRow(name ? listEl.querySelector(`.fm-row[data-name="${CSS.escape(name)}"]`) : null);
  }

  function findEntry(name) {
    return entries.find((entry) => entry.name === name) || null;
  }

  function openDownload(entry) {
    const link = document.createElement('a');
    link.href = api.downloadUrl(entry.path);
    link.download = entry.name;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function previewImage(entry) {
    const width = Math.min(Math.max(320, Math.round(window.innerWidth * 0.78)), 880);
    infoDialog(
      entry.name,
      `<div class="image-preview"><img src="${api.downloadUrl(entry.path, true)}" alt="${escapeHtml(entry.name)}"></div>`,
      { width },
    );
  }

  function activateEntry(entry) {
    if (!entry) return;
    if (entry.broken) {
      toast('符号链接的目标不存在', 2);
      return;
    }
    if (entry.isDir) {
      navigate(entry.path);
      return;
    }
    if (isImageFile(entry.name) && extOf(entry.name) !== 'svg') {
      previewImage(entry);
      return;
    }
    if (isProbablyText(entry.name)) {
      ctx.launch('editor', { path: entry.path });
      return;
    }
    openDownload(entry);
  }

  async function load(dir, { pushHistory = false } = {}) {
    const seq = ++requestSeq;
    listEl.classList.add('is-loading');
    refreshBtn.classList.add('spinning');
    try {
      const data = await api.list(dir);
      if (destroyed || seq !== requestSeq) return false;
      if (data.path !== cwd) cancelDirSizes();
      cwd = data.path;
      parentPath = data.parent;
      entries = data.entries || [];
      if (pushHistory) {
        history = history.slice(0, histIndex + 1);
        if (history[history.length - 1] !== cwd) history.push(cwd);
        histIndex = history.length - 1;
      } else if (history[histIndex] !== cwd) {
        history[histIndex] = cwd;
      }
      renderBreadcrumb();
      renderList();
      return true;
    } catch (error) {
      if (destroyed) return false;
      toast(errorMessage(error, '无法打开目录'), 2);
      return false;
    } finally {
      if (seq === requestSeq) {
        listEl.classList.remove('is-loading');
        refreshBtn.classList.remove('spinning');
      }
    }
  }

  function navigate(path, { push = true } = {}) {
    const target = normalizePath(path);
    if (!isWithin(root, target)) {
      toast('路径超出允许访问的根目录', 2);
      return;
    }
    load(target, { pushHistory: push });
  }

  async function goBack() {
    if (histIndex <= 0) return;
    const previousIndex = histIndex;
    histIndex -= 1;
    const ok = await load(history[histIndex], { pushHistory: false });
    if (!ok) histIndex = previousIndex;
    updateNavState();
  }

  async function goForward() {
    if (histIndex >= history.length - 1) return;
    const previousIndex = histIndex;
    histIndex += 1;
    const ok = await load(history[histIndex], { pushHistory: false });
    if (!ok) histIndex = previousIndex;
    updateNavState();
  }

  function goUp() {
    if (!parentPath || !isWithin(root, parentPath)) return;
    navigate(parentPath);
  }

  async function refresh() {
    cancelDirSizes();
    dirSizes.clear();
    await load(cwd, { pushHistory: false });
  }

  async function createFolder() {
    const name = await promptDialog('新建文件夹', '新建文件夹', { placeholder: '文件夹名称' });
    if (!name) return;
    if (name.includes('/') || name === '.' || name === '..') {
      toast('名称不能包含斜杠', 2);
      return;
    }
    try {
      await api.mkdir(joinPath(cwd, name));
      toast('文件夹已创建', 1);
      await load(cwd, { pushHistory: false });
    } catch (error) {
      toast(errorMessage(error), 2);
    }
  }

  async function createFile() {
    const name = await promptDialog('新建文件', 'untitled.txt', { placeholder: '文件名' });
    if (!name) return;
    if (name.includes('/') || name === '.' || name === '..') {
      toast('名称不能包含斜杠', 2);
      return;
    }
    const target = joinPath(cwd, name);
    try {
      await api.writeFile(target, '');
      toast('文件已创建', 1);
      await load(cwd, { pushHistory: false });
      ctx.launch('editor', { path: target });
    } catch (error) {
      toast(errorMessage(error), 2);
    }
  }

  async function renameEntry(entry) {
    const nextName = await promptDialog('重命名', entry.name, { placeholder: '新名称' });
    if (!nextName || nextName === entry.name) return;
    if (nextName.includes('/') || nextName === '.' || nextName === '..') {
      toast('名称不能包含斜杠', 2);
      return;
    }
    try {
      await api.rename(entry.path, joinPath(dirname(entry.path), nextName));
      dirSizes.delete(entry.path);
      toast('已重命名', 1);
      await load(cwd, { pushHistory: false });
    } catch (error) {
      toast(errorMessage(error), 2);
    }
  }

  async function deleteEntry(entry) {
    const kind = entry.isDir ? '目录' : '文件';
    const extra = entry.isDir ? '\n目录内的所有内容也会一并删除。' : '';
    const ok = await confirmDialog(`确定要删除${kind}“${entry.name}”吗？${extra}`, {
      title: '删除确认',
      icon: 3,
      okText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.remove(entry.path);
      dirSizes.delete(entry.path);
      toast('已删除', 1);
      await load(cwd, { pushHistory: false });
    } catch (error) {
      toast(errorMessage(error), 2);
    }
  }

  async function gotoPath() {
    const value = await promptDialog('跳转到路径', cwd, { placeholder: '输入绝对路径或相对路径' });
    if (!value) return;
    const target = value.startsWith('/') ? normalizePath(value) : joinPath(cwd, value);
    if (!isWithin(root, target)) {
      toast('路径超出允许访问的根目录', 2);
      return;
    }
    navigate(target);
  }

  async function uploadFiles(fileList) {
    const files = [...fileList];
    if (files.length === 0) return;
    const maxSize = 25 * 1024 * 1024;
    const oversized = files.find((file) => file.size > maxSize);
    if (oversized) {
      toast(`文件“${oversized.name}”超过 25 MB 限制`, 2);
      return;
    }
    const loadIndex = loading(`正在上传 ${files.length} 个文件...`);
    const targetDir = cwd;
    let okCount = 0;
    const errors = [];
    for (const [index, file] of files.entries()) {
      updateLoading(loadIndex, `正在上传 (${index + 1}/${files.length})：${file.name}`);
      try {
        const base64 = await fileToBase64(file);
        await api.upload(targetDir, file.name, base64);
        okCount += 1;
      } catch (error) {
        errors.push(`${file.name}: ${errorMessage(error)}`);
      }
    }
    closeLoading(loadIndex);
    if (destroyed) return;
    if (okCount > 0) toast(`已上传 ${okCount} 个文件`, 1);
    if (errors.length > 0) toast(errors.slice(0, 2).join('；'), 2, 4000);
    await load(cwd, { pushHistory: false });
  }

  async function archiveSelection() {
    if (archiveBusy) return;
    const names = selectedNames();
    const targets = names.size > 0
      ? [...names].map((name) => findEntry(name)).filter((entry) => entry && !entry.broken)
      : lastVisibleEntries.filter((entry) => !entry.broken);
    if (targets.length === 0) {
      toast('没有可打包的项目', 2);
      return;
    }
    archiveBusy = true;
    archiveBtn.disabled = true;
    archiveBtn.classList.add('spinning');
    const loadIndex = loading(`正在打包 ${targets.length} 项...`);
    try {
      const zipName = `${basename(cwd) || 'archive'}.zip`;
      await api.downloadArchive(targets.map((entry) => entry.path), { base: cwd, name: zipName });
      if (!destroyed) toast(`已开始下载 ${zipName}`, 1);
    } catch (error) {
      if (!destroyed) toast(errorMessage(error, '打包失败'), 2);
    } finally {
      archiveBusy = false;
      archiveBtn.disabled = false;
      archiveBtn.classList.remove('spinning');
      closeLoading(loadIndex);
    }
  }

  listEl.addEventListener('click', (event) => {
    const actionBtn = event.target.closest('[data-row-action]');
    const row = event.target.closest('.fm-row');
    if (!row) {
      if (!event.target.closest('.fm-row')) setSelected(null);
      return;
    }
    const entry = findEntry(row.dataset.name);
    if (!entry) return;
    const mode = event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'single';
    selectRow(row, mode);
    if (!actionBtn) return;
    event.stopPropagation();
    const action = actionBtn.dataset.rowAction;
    if (action === 'open') activateEntry(entry);
    else if (action === 'download') openDownload(entry);
    else if (action === 'rename') renameEntry(entry);
    else if (action === 'delete') deleteEntry(entry);
  });

  listEl.addEventListener('dblclick', (event) => {
    if (event.target.closest('[data-row-action]')) return;
    const row = event.target.closest('.fm-row');
    if (!row) return;
    activateEntry(findEntry(row.dataset.name));
  });

  listEl.addEventListener('keydown', (event) => {
    const row = event.target.closest('.fm-row');
    if (!row) return;
    const entry = findEntry(row.dataset.name);
    if (!entry) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      activateEntry(entry);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      deleteEntry(entry);
    } else if (event.key === 'F2') {
      event.preventDefault();
      renameEntry(entry);
    }
  });

  shortcutsEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.fm-shortcut');
    if (!btn) return;
    navigate(btn.dataset.path);
  });

  breadcrumbEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.fm-crumb');
    if (!btn) return;
    navigate(btn.dataset.path);
  });

  backBtn.addEventListener('click', goBack);
  forwardBtn.addEventListener('click', goForward);
  upBtn.addEventListener('click', goUp);
  refreshBtn.addEventListener('click', refresh);

  hiddenBtn.addEventListener('click', () => {
    showHidden = !showHidden;
    hiddenBtn.setAttribute('aria-pressed', showHidden ? 'true' : 'false');
    hiddenBtn.title = showHidden ? '隐藏以点开头的文件' : '显示以点开头的文件';
    const _hi = hiddenBtn.querySelector('.material-symbols-rounded'); if (_hi) _hi.textContent = showHidden ? 'visibility' : 'visibility_off';
    renderList();
  });

  let filterTimer = null;
  filterEl.addEventListener('input', () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
      filterText = filterEl.value;
      renderList();
    }, 80);
  });

  appEl.querySelector('.fm-toolbar').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'goto') gotoPath();
    else if (action === 'new-folder') createFolder();
    else if (action === 'new-file') createFile();
    else if (action === 'upload') fileInputEl.click();
    else if (action === 'archive') archiveSelection();
    else if (action === 'terminal') ctx.launch('terminal', { cwd });
  });

  fileInputEl.addEventListener('change', () => {
    const files = [...fileInputEl.files];
    fileInputEl.value = '';
    if (files.length > 0) uploadFiles(files);
  });

  const dragHasFiles = (event) => {
    const types = event.dataTransfer?.types;
    return types ? [...types].includes('Files') : false;
  };
  let dragDepth = 0;

  appEl.addEventListener('dragenter', (event) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    appEl.classList.add('dragging');
  });
  appEl.addEventListener('dragover', (event) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  appEl.addEventListener('dragleave', (event) => {
    if (!dragHasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) appEl.classList.remove('dragging');
  });
  appEl.addEventListener('drop', (event) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    appEl.classList.remove('dragging');
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length > 0) uploadFiles(files);
  });

  renderBreadcrumb();
  updateNavState();
  renderList();
  load(cwd, { pushHistory: false });

  return () => {
    destroyed = true;
    requestSeq += 1;
    clearTimeout(filterTimer);
    cancelDirSizes();
  };
}

export default {
  id: 'files',
  name: '文件管理',
  description: '浏览、编辑与管理服务器文件',
  icon: 'folder',
  color: '#FBBC04',
  defaultSize: { width: 980, height: 600 },
  minSize: { width: 420, height: 300 },
  mount,
};
