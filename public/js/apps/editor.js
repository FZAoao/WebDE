import { api } from '../api.js';
import { toast, confirmDialog, promptDialog } from '../ui.js';
import {
  basename,
  dirname,
  joinPath,
  normalizePath,
  formatBytes,
  formatDateTime,
  errorMessage,
} from '../utils.js';

function mount(container, ctx) {
  const session = ctx.session || {};
  const root = session.root || '/';
  let path = '';
  let savedContent = '';
  let dirty = false;
  let wrap = false;
  let destroyed = false;
  let busy = false;

  container.innerHTML = `
    <div class="editor-app">
      <div class="editor-toolbar">
        <div class="editor-path-wrap">
          <span class="material-symbols-rounded" aria-hidden="true">description</span>
          <input class="editor-path" type="text" placeholder="输入文件路径后按 Enter 打开" autocomplete="off" spellcheck="false" aria-label="文件路径">
        </div>
        <button type="button" class="tool-btn editor-open" title="打开文件">
          <span class="material-symbols-rounded" aria-hidden="true">folder_open</span><span>打开</span>
        </button>
        <button type="button" class="tool-btn editor-save" title="保存 (Ctrl+S)">
          <span class="material-symbols-rounded" aria-hidden="true">save</span><span>保存</span>
        </button>
        <button type="button" class="tool-btn editor-wrap" title="切换自动换行" aria-pressed="false">
          <span class="material-symbols-rounded" aria-hidden="true">wrap_text</span><span>换行</span>
        </button>
      </div>
      <div class="editor-body">
        <div class="editor-gutter" aria-hidden="true">1</div>
        <textarea class="editor-textarea" spellcheck="false" wrap="off" aria-label="文本内容"></textarea>
      </div>
      <footer class="editor-status">
        <span class="editor-pos">行 1，列 1</span>
        <span class="editor-info"></span>
        <span class="editor-encoding">UTF-8 · 纯文本</span>
      </footer>
    </div>
  `;

  const pathInput = container.querySelector('.editor-path');
  const openBtn = container.querySelector('.editor-open');
  const saveBtn = container.querySelector('.editor-save');
  const wrapBtn = container.querySelector('.editor-wrap');
  const gutterEl = container.querySelector('.editor-gutter');
  const textarea = container.querySelector('.editor-textarea');
  const posEl = container.querySelector('.editor-pos');
  const infoEl = container.querySelector('.editor-info');
  const editorBody = container.querySelector('.editor-body');

  function updateTitle() {
    const name = path ? basename(path) : '未命名';
    ctx.setTitle(`编辑器 - ${name}${dirty ? ' •' : ''}`);
    saveBtn.classList.toggle('has-changes', dirty);
  }

  function countLines(text) {
    let count = 1;
    let index = text.indexOf('\n');
    while (index !== -1) {
      count += 1;
      index = text.indexOf('\n', index + 1);
    }
    return count;
  }

  let gutterLines = 0;
  function updateGutter() {
    const lines = countLines(textarea.value);
    if (lines === gutterLines) return; // 行数未变时跳过重建，大文件输入不再卡顿
    gutterLines = lines;
    const digits = Math.max(2, String(lines).length);
    const numbers = new Array(lines);
    for (let i = 0; i < lines; i += 1) numbers[i] = i + 1;
    gutterEl.textContent = numbers.join('\n');
    gutterEl.style.minWidth = `calc(${digits}ch + 22px)`;
    syncScroll();
  }

  let posFrame = 0;
  function updatePosition() {
    if (posFrame) return;
    posFrame = requestAnimationFrame(() => {
      posFrame = 0;
      if (destroyed) return;
      const position = textarea.selectionStart || 0;
      const value = textarea.value;
      const lineStart = value.lastIndexOf('\n', position - 1) + 1;
      const line = countLines(value.slice(0, lineStart));
      const col = position - lineStart + 1;
      posEl.textContent = `行 ${line}，列 ${col}`;
    });
  }

  function syncScroll() {
    gutterEl.scrollTop = textarea.scrollTop;
  }

  function refreshState() {
    updateGutter();
    updatePosition();
    updateTitle();
  }

  function handleInput() {
    const nextDirty = textarea.value !== savedContent;
    if (nextDirty !== dirty) {
      dirty = nextDirty;
      updateTitle();
    }
    updateGutter();
    updatePosition();
  }

  async function confirmDiscard() {
    if (!dirty) return true;
    return confirmDialog('当前文件有未保存的更改，继续操作将丢失这些修改。', {
      title: '未保存的更改',
      okText: '放弃更改',
      cancelText: '继续编辑',
      danger: true,
    });
  }

  async function openPath(rawPath, { silent = false } = {}) {
    if (busy) return false;
    let target = String(rawPath || '').trim();
    if (!target) {
      toast('请输入文件路径', 2);
      return false;
    }
    if (!target.startsWith('/')) {
      const base = path ? dirname(path) : root;
      target = joinPath(base, target);
    } else {
      target = normalizePath(target);
    }
    if (!(await confirmDiscard())) return false;

    busy = true;
    openBtn.disabled = true;
    try {
      const data = await api.readFile(target);
      if (destroyed) return false;
      path = data.path;
      savedContent = data.content;
      textarea.value = data.content;
      pathInput.value = path;
      dirty = false;
      infoEl.textContent = `${formatBytes(data.size)} · ${formatDateTime(data.mtimeMs)}`;
      refreshState();
      textarea.scrollTop = 0;
      textarea.setSelectionRange(0, 0);
      syncScroll();
      updatePosition();
      if (!silent) toast('文件已打开', 1);
      textarea.focus();
      return true;
    } catch (error) {
      if (!destroyed) toast(errorMessage(error, '无法打开文件'), 2);
      return false;
    } finally {
      busy = false;
      openBtn.disabled = false;
    }
  }

  async function saveFile() {
    if (busy) return false;
    let target = path;
    if (!target) {
      target = await promptDialog('保存文件', joinPath(root, 'untitled.txt'), { placeholder: '保存路径' });
      if (!target) return false;
      target = target.startsWith('/') ? normalizePath(target) : joinPath(root, target);
    }
    busy = true;
    saveBtn.disabled = true;
    try {
      const content = textarea.value;
      const result = await api.writeFile(target, content);
      if (destroyed) return false;
      path = result.path;
      savedContent = content;
      pathInput.value = path;
      dirty = false;
      infoEl.textContent = `${formatBytes(result.size)} · ${formatDateTime(result.mtimeMs)}`;
      updateTitle();
      updatePosition();
      toast('已保存', 1);
      return true;
    } catch (error) {
      if (!destroyed) toast(errorMessage(error, '保存失败'), 2);
      return false;
    } finally {
      busy = false;
      saveBtn.disabled = false;
    }
  }

  textarea.addEventListener('input', handleInput);
  textarea.addEventListener('scroll', syncScroll);
  textarea.addEventListener('keyup', updatePosition);
  textarea.addEventListener('click', updatePosition);
  textarea.addEventListener('select', updatePosition);

  textarea.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveFile();
      return;
    }
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.setRangeText('  ', start, end, 'end');
      handleInput();
      return;
    }
    if (event.key === 'Enter' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const before = textarea.value.slice(0, start);
      const lineStart = before.lastIndexOf('\n') + 1;
      const currentLine = before.slice(lineStart);
      const indentMatch = /^[ \t]*/.exec(currentLine);
      const indent = indentMatch ? indentMatch[0] : '';
      if (indent) {
        event.preventDefault();
        textarea.setRangeText(`\n${indent}`, start, end, 'end');
        handleInput();
      }
    }
  });

  pathInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      openPath(pathInput.value);
    }
  });

  openBtn.addEventListener('click', () => openPath(pathInput.value));

  saveBtn.addEventListener('click', () => saveFile());

  wrapBtn.addEventListener('click', () => {
    wrap = !wrap;
    textarea.wrap = wrap ? 'soft' : 'off';
    textarea.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
    textarea.style.overflowX = wrap ? 'hidden' : 'auto';
    wrapBtn.classList.toggle('active', wrap);
    wrapBtn.setAttribute('aria-pressed', wrap ? 'true' : 'false');
    textarea.focus();
  });

  editorBody.addEventListener('click', (event) => {
    if (event.target === editorBody) textarea.focus();
  });

  ctx.onFocus(() => {
    setTimeout(() => {
      if (!destroyed && document.activeElement !== pathInput) textarea.focus({ preventScroll: true });
    }, 0);
  });

  ctx.onBeforeClose(async () => {
    if (!dirty) return true;
    return confirmDialog(
      path ? `文件“${basename(path)}”有未保存的更改，确定要关闭吗？` : '内容有未保存的更改，确定要关闭吗？',
      { title: '未保存的更改', okText: '放弃更改', cancelText: '继续编辑', danger: true },
    );
  });

  ctx.onClose(() => {
    destroyed = true;
    if (posFrame) cancelAnimationFrame(posFrame);
  });

  updateGutter();
  updatePosition();
  updateTitle();

  if (ctx.args?.path) {
    pathInput.value = ctx.args.path;
    openPath(ctx.args.path, { silent: true }).then((opened) => {
      if (!opened && !destroyed) textarea.focus({ preventScroll: true });
    });
  } else {
    setTimeout(() => textarea.focus({ preventScroll: true }), 0);
  }

  return () => {
    destroyed = true;
  };
}

export default {
  id: 'editor',
  name: '文本编辑器',
  description: '在线编辑服务器上的文本文件',
  icon: 'edit_note',
  color: '#A142F4',
  defaultSize: { width: 840, height: 560 },
  minSize: { width: 420, height: 300 },
  mount,
};
