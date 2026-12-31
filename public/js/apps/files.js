import { api, fileToBase64 } from '../api.js';
import { toast, confirmDialog, promptDialog, loading, closeLoading } from '../ui.js';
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
    { label: '根目录', path: root, icon: 'layui-icon-home' },
    { label: home === root ? '主目录' : `~ ${basename(home)}`, path: home, icon: 'layui-icon-user' },
    { label: 'etc', path: joinPath(root, 'etc'), icon: 'layui-icon-set-sm' },
    { label: 'var/log', path: joinPath(root, 'var/log'), icon: 'layui-icon-log' },
    { label: 'tmp', path: joinPath(root, 'tmp'), icon: 'layui-icon-file' },
    { label: 'home', path: joinPath(root, 'home'), icon: 'layui-icon-friends' },
    { label: 'opt', path: joinPath(root, 'opt'), icon: 'layui-icon-component' },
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
              <i class="layui-icon ${item.icon}" aria-hidden="true"></i>
              <span>${escapeHtml(item.label)}</span>
            </button>
          `).join('')}
        </div>
      </aside>
      <section class="fm-main">
        <div class="fm-toolbar">
          <div class="fm-nav">
            <button type="button" class="icon-btn" data-action="back" title="后退" aria-label="后退"><i class="layui-icon layui-icon-left"></i></button>
            <button type="button" class="icon-btn" data-action="forward" title="前进" aria-label="前进"><i class="layui-icon layui-icon-right"></i></button>
            <button type="button" class="icon-btn" data-action="up" title="上一级" aria-label="上一级"><i class="layui-icon layui-icon-up"></i></button>
            <button type="button" class="icon-btn" data-action="refresh" title="刷新" aria-label="刷新"><i class="layui-icon layui-icon-refresh"></i></button>
          </div>
          <div class="fm-pathbar">
            <i class="layui-icon layui-icon-folder-open fm-path-icon" aria-hidden="true"></i>
            <div class="fm-breadcrumb" role="navigation" aria-label="当前路径"></div>
            <button type="button" class="icon-btn fm-goto" data-action="goto" title="跳转到路径" aria-label="跳转到路径"><i class="layui-icon layui-icon-edit"></i></button>
          </div>
          <label class="fm-search">
            <i class="layui-icon layui-icon-search" aria-hidden="true"></i>
            <input class="fm-filter" type="search" placeholder="过滤当前目录" autocomplete="off" spellcheck="false" aria-label="过滤当前目录">
          </label>
          <div class="fm-actions">
            <button type="button" class="icon-btn" data-action="hidden" title="隐藏以点开头的文件" aria-label="切换隐藏文件" aria-pressed="true"><i class="layui-icon layui-icon-eye"></i></button>
            <button type="button" class="icon-btn" data-action="new-folder" title="新建文件夹" aria-label="新建文件夹"><i class="layui-icon layui-icon-add-1"></i></button>
            <button type="button" class="icon-btn" data-action="new-file" title="新建文件" aria-label="新建文件"><i class="layui-icon layui-icon-file-b"></i></button>
            <button type="button" class="icon-btn" data-action="upload" title="上传文件" aria-label="上传文件"><i class="layui-icon layui-icon-upload"></i></button>
            <button type="button" class="icon-btn" data-action="terminal" title="在终端中打开" aria-label="在终端中打开"><i class="layui-icon layui-icon-console"></i></button>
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
          <i class="layui-icon layui-icon-upload-drag"></i>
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

  let lastVisibleEntries = [];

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
          <i class="layui-icon ${entries.length ? 'layui-icon-search' : 'layui-icon-folder-open'}"></i>
          <p>${entries.length ? '没有匹配的项目' : '此目录为空'}</p>
        </div>
      `;
    } else {
      listEl.innerHTML = visible.map((entry) => {
        const visual = fileVisual(entry);
        const openIcon = entry.isDir ? 'layui-icon-right' : isImageFile(entry.name) ? 'layui-icon-eye' : 'layui-icon-edit';
        const openTitle = entry.isDir ? '打开' : isImageFile(entry.name) ? '预览图片' : isProbablyText(entry.name) ? '用编辑器打开' : '下载';
        const downloadButton = entry.isDir ? '' : `
          <button type="button" class="row-btn" data-row-action="download" title="下载" aria-label="下载 ${escapeHtml(entry.name)}">
            <i class="layui-icon layui-icon-download-circle"></i>
          </button>
        `;
        const linkMark = entry.isSymlink ? `<i class="layui-icon layui-icon-link fm-link-mark" title="符号链接${entry.broken ? '（目标不存在）' : ''}"></i>` : '';
        return `
          <div class="fm-row${entry.broken ? ' broken' : ''}" data-name="${escapeHtml(entry.name)}" tabindex="0" role="option" aria-selected="false">
            <span class="fm-col-name">
              <i class="layui-icon ${visual.icon} fm-file-icon ${visual.cls}" aria-hidden="true"></i>
              <span class="fm-name">${escapeHtml(entry.name)}</span>
              ${linkMark}
            </span>
            <span class="fm-col-size">${entry.isDir ? '—' : formatBytes(entry.size)}</span>
            <span class="fm-col-time">${formatDateTime(entry.mtimeMs)}</span>
            <span class="fm-col-mode">${escapeHtml(entry.mode || '-')}</span>
            <span class="fm-col-actions">
              <button type="button" class="row-btn" data-row-action="open" title="${openTitle}" aria-label="${openTitle} ${escapeHtml(entry.name)}">
                <i class="layui-icon ${openIcon}"></i>
              </button>
              ${downloadButton}
              <button type="button" class="row-btn" data-row-action="rename" title="重命名" aria-label="重命名 ${escapeHtml(entry.name)}">
                <i class="layui-icon layui-icon-edit"></i>
              </button>
              <button type="button" class="row-btn danger" data-row-action="delete" title="删除" aria-label="删除 ${escapeHtml(entry.name)}">
                <i class="layui-icon layui-icon-delete"></i>
              </button>
            </span>
          </div>
        `;
      }).join('');
    }
    const total = entries.length;
    countEl.textContent = `共 ${total} 项${visible.length !== total ? `，显示 ${visible.length} 项` : ''}`;
    pathStatusEl.textContent = cwd;
    updateNavState();
    updateSidebarActive();
  }

  function setSelected(name) {
    for (const row of listEl.querySelectorAll('.fm-row')) {
      const selected = row.dataset.name === name;
      row.classList.toggle('selected', selected);
      row.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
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
    const width = Math.min(Math.max(320, window.innerWidth * 0.8), 900);
    const height = Math.min(Math.max(260, window.innerHeight * 0.72), 660);
    window.layui.layer.open({
      type: 1,
      title: escapeHtml(entry.name),
      area: [`${width}px`, `${height}px`],
      shadeClose: true,
      anim: 3,
      content: `<div class="image-preview"><img src="${api.downloadUrl(entry.path, true)}" alt="${escapeHtml(entry.name)}"></div>`,
    });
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
    let okCount = 0;
    const errors = [];
    for (const file of files) {
      try {
        const base64 = await fileToBase64(file);
        await api.upload(cwd, file.name, base64);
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

  listEl.addEventListener('click', (event) => {
    const actionBtn = event.target.closest('[data-row-action]');
    const row = event.target.closest('.fm-row');
    if (!row) return;
    const entry = findEntry(row.dataset.name);
    if (!entry) return;
    setSelected(entry.name);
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
    hiddenBtn.querySelector('i').className = `layui-icon ${showHidden ? 'layui-icon-eye' : 'layui-icon-eye-invisible'}`;
    renderList();
  });

  filterEl.addEventListener('input', () => {
    filterText = filterEl.value;
    renderList();
  });

  appEl.querySelector('.fm-toolbar').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'goto') gotoPath();
    else if (action === 'new-folder') createFolder();
    else if (action === 'new-file') createFile();
    else if (action === 'upload') fileInputEl.click();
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

  listEl.addEventListener('click', (event) => {
    if (!event.target.closest('.fm-row')) setSelected(null);
  });

  renderBreadcrumb();
  updateNavState();
  renderList();
  load(cwd, { pushHistory: false });

  return () => {
    destroyed = true;
    requestSeq += 1;
  };
}

export default {
  id: 'files',
  name: '文件管理',
  description: '浏览、编辑与管理服务器文件',
  icon: 'layui-icon-folder',
  color: '#f6c453',
  defaultSize: { width: 980, height: 600 },
  minSize: { width: 420, height: 300 },
  mount,
};
