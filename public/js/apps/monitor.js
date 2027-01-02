import { api } from '../api.js';
import { toast, confirmDialog } from '../ui.js';
import {
  escapeHtml,
  formatBytes,
  formatUptime,
  formatDateTime,
  formatPercent,
  formatClockTime,
  clamp,
  errorMessage,
} from '../utils.js';

class HistoryChart {
  constructor(canvas, color) {
    this.canvas = canvas;
    this.color = color;
    this.ctx = canvas.getContext('2d');
    this.values = [];
    this.width = 0;
    this.height = 0;
    this.gridColor = null;
    this.resizeObserver = null;
    this.onWindowResize = () => this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    } else {
      window.addEventListener('resize', this.onWindowResize);
    }
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.width = rect.width;
    this.height = rect.height;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.gridColor = null;
    this.draw();
  }

  invalidateTheme() {
    this.gridColor = null;
    this.draw();
  }

  push(value) {
    this.values.push(clamp(Number(value) || 0, 0, 100));
    if (this.values.length > 60) this.values.shift();
    this.draw();
  }

  draw() {
    if (this.width <= 0 || this.height <= 0) return;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (this.gridColor === null) {
      this.gridColor = getComputedStyle(this.canvas).getPropertyValue('--chart-grid').trim() || 'rgba(255,255,255,0.08)';
    }
    const gridColor = this.gridColor;
    const padTop = 10;
    const padBottom = 8;
    const plotH = h - padTop - padBottom;

    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (let i = 0; i <= 4; i += 1) {
      const y = padTop + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(w, Math.round(y) + 0.5);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    if (this.values.length === 0) return;

    const n = this.values.length;
    const slots = 60;
    const points = this.values.map((value, index) => {
      const x = 6 + ((slots - n + index) / (slots - 1)) * (w - 12);
      const y = padTop + plotH * (1 - value / 100);
      return { x, y };
    });

    const gradient = ctx.createLinearGradient(0, padTop, 0, h);
    gradient.addColorStop(0, this.color + '55');
    gradient.addColorStop(1, this.color + '05');

    ctx.beginPath();
    ctx.moveTo(points[0].x, h - padBottom);
    ctx.lineTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      const midX = (prev.x + curr.x) / 2;
      const midY = (prev.y + curr.y) / 2;
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    }
    const lastPt = points[points.length - 1];
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.lineTo(lastPt.x, h - padBottom);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      const midX = (prev.x + curr.x) / 2;
      const midY = (prev.y + curr.y) / 2;
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    }
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 2.25;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    const last = points[points.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(last.x, last.y, 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = this.color + '66';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  destroy() {
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
  }
}

function meterClass(percent) {
  if (percent >= 90) return 'danger';
  if (percent >= 70) return 'warn';
  return '';
}

function mount(container, ctx) {
  const session = ctx.session || {};
  const root = session.root || '/';

  let destroyed = false;
  let autoRefresh = true;
  let tickTimer = null;
  let lastProcessAt = 0;
  let systemBusy = false;
  let processBusy = false;
  let processSeq = 0;
  let currentSort = 'cpu';
  let filterText = '';
  let processes = [];
  let processTotal = 0;
  let errorNotified = false;

  container.innerHTML = `
    <div class="monitor-app">
      <div class="monitor-scroll">
        <div class="monitor-toolbar">
          <div class="monitor-heading">
            <span class="monitor-live-dot" aria-hidden="true"></span>
            <span>实时监控</span>
            <small class="monitor-updated">等待数据...</small>
          </div>
          <div class="monitor-controls">
            <label class="monitor-auto-wrap">
              <input type="checkbox" class="monitor-auto" checked>
              <span>自动刷新</span>
            </label>
            <button type="button" class="tool-btn monitor-refresh" title="立即刷新">
              <span class="material-symbols-rounded" aria-hidden="true">refresh</span><span>刷新</span>
            </button>
          </div>
        </div>

        <div class="stat-grid">
          <div class="stat-card">
            <div class="stat-card-head"><span>CPU 使用率</span><span class="material-symbols-rounded" aria-hidden="true">memory</span></div>
            <div class="stat-value"><span data-stat="cpuPercent">--</span><small>%</small></div>
            <div class="meter"><span data-meter="cpu"></span></div>
            <div class="stat-sub" data-stat="cpuSub">--</div>
          </div>
          <div class="stat-card">
            <div class="stat-card-head"><span>内存使用</span><span class="material-symbols-rounded" aria-hidden="true">donut_large</span></div>
            <div class="stat-value"><span data-stat="memUsed">--</span></div>
            <div class="meter"><span data-meter="mem"></span></div>
            <div class="stat-sub" data-stat="memSub">--</div>
          </div>
          <div class="stat-card">
            <div class="stat-card-head"><span>根磁盘</span><span class="material-symbols-rounded" aria-hidden="true">hard_drive</span></div>
            <div class="stat-value"><span data-stat="diskPercent">--</span><small>%</small></div>
            <div class="meter"><span data-meter="disk"></span></div>
            <div class="stat-sub" data-stat="diskSub">--</div>
          </div>
          <div class="stat-card">
            <div class="stat-card-head"><span>系统负载</span><span class="material-symbols-rounded" aria-hidden="true">speed</span></div>
            <div class="stat-value"><span data-stat="load1">--</span></div>
            <div class="stat-sub" data-stat="loadSub">--</div>
            <div class="stat-sub stat-sub-secondary" data-stat="uptimeSub">--</div>
          </div>
        </div>

        <div class="chart-grid">
          <div class="chart-card">
            <div class="chart-head"><span>CPU 历史</span><span class="chart-value" data-chart-value="cpu">0%</span></div>
            <canvas class="chart-canvas" data-chart="cpu" aria-label="CPU 历史曲线"></canvas>
          </div>
          <div class="chart-card">
            <div class="chart-head"><span>内存历史</span><span class="chart-value" data-chart-value="mem">0%</span></div>
            <canvas class="chart-canvas" data-chart="mem" aria-label="内存历史曲线"></canvas>
          </div>
        </div>

        <div class="proc-card">
          <div class="proc-toolbar">
            <div class="proc-title">进程 <span class="proc-count">--</span></div>
            <label class="proc-search">
              <span class="material-symbols-rounded" aria-hidden="true">search</span>
              <input class="proc-filter" type="search" placeholder="搜索 PID / 用户 / 命令" aria-label="搜索进程" autocomplete="off" spellcheck="false">
            </label>
            <label class="proc-sort-wrap">
              <span>排序</span>
              <select class="proc-sort" aria-label="进程排序方式">
                <option value="cpu">CPU 占用</option>
                <option value="mem">内存占用</option>
                <option value="rss">常驻内存</option>
                <option value="pid">PID</option>
              </select>
            </label>
          </div>
          <div class="proc-table-wrap">
            <table class="proc-table">
              <thead>
                <tr>
                  <th>PID</th>
                  <th class="col-user">用户</th>
                  <th class="num">CPU%</th>
                  <th class="num">内存%</th>
                  <th class="num col-rss">RSS</th>
                  <th class="col-stat">状态</th>
                  <th class="col-time">运行时长</th>
                  <th>命令</th>
                  <th class="col-act"><span class="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody class="proc-body">
                <tr><td colspan="9" class="proc-empty-cell">正在加载进程...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  const appEl = container.querySelector('.monitor-app');
  const scrollEl = container.querySelector('.monitor-scroll');
  const updatedEl = container.querySelector('.monitor-updated');
  const liveDotEl = container.querySelector('.monitor-live-dot');
  const refreshBtn = container.querySelector('.monitor-refresh');
  const autoInput = container.querySelector('.monitor-auto');
  const filterEl = container.querySelector('.proc-filter');
  const sortEl = container.querySelector('.proc-sort');
  const procBody = container.querySelector('.proc-body');
  const procCountEl = container.querySelector('.proc-count');

  const stat = (name) => container.querySelector(`[data-stat="${name}"]`);
  const meter = (name) => container.querySelector(`[data-meter="${name}"]`);

  const cpuChart = new HistoryChart(container.querySelector('canvas[data-chart="cpu"]'), '#34A853');
  const memChart = new HistoryChart(container.querySelector('canvas[data-chart="mem"]'), '#4285F4');

  function isWindowVisible() {
    if (document.hidden) return false;
    const win = container.closest('.window');
    return !(win && win.classList.contains('minimized'));
  }

  function setOfflineState(offline) {
    liveDotEl.classList.toggle('offline', offline);
    updatedEl.classList.toggle('error', offline);
  }

  function renderSystem(data) {
    const cpuPct = Number(data.cpu?.percent) || 0;
    stat('cpuPercent').textContent = formatPercent(cpuPct).replace('%', '');
    meter('cpu').style.width = `${clamp(cpuPct, 0, 100)}%`;
    meter('cpu').className = meterClass(cpuPct);
    const cpuSub = `${data.cpu?.cores ?? '?'} 核 · ${data.cpu?.model || '未知处理器'}`;
    stat('cpuSub').textContent = cpuSub;
    stat('cpuSub').title = cpuSub;

    const memory = data.memory || {};
    const memPct = Number(memory.percent) || 0;
    stat('memUsed').textContent = formatBytes(memory.used || 0);
    meter('mem').style.width = `${clamp(memPct, 0, 100)}%`;
    meter('mem').className = meterClass(memPct);
    const swapText = memory.swapTotal > 0 ? ` · Swap ${formatPercent(memory.swapPercent)}` : '';
    stat('memSub').textContent = `共 ${formatBytes(memory.total || 0)} · ${formatPercent(memPct)}${swapText}`;

    const disks = data.disks || [];
    const rootDisk = disks.find((disk) => disk.mount === root) || disks.find((disk) => disk.mount === '/') || disks[0];
    if (rootDisk) {
      const diskPct = Number(rootDisk.percent) || 0;
      stat('diskPercent').textContent = formatPercent(diskPct).replace('%', '');
      meter('disk').style.width = `${clamp(diskPct, 0, 100)}%`;
      meter('disk').className = meterClass(diskPct);
      stat('diskSub').textContent = `${formatBytes(rootDisk.used)} / ${formatBytes(rootDisk.size)} · ${rootDisk.mount}`;
      stat('diskSub').title = `${rootDisk.fs} → ${rootDisk.mount}`;
    } else {
      stat('diskPercent').textContent = '--';
      meter('disk').style.width = '0%';
      stat('diskSub').textContent = '无磁盘数据';
    }

    const loadavg = data.loadavg || [0, 0, 0];
    stat('load1').textContent = Number(loadavg[0] || 0).toFixed(2);
    stat('loadSub').textContent = `5 分钟 ${Number(loadavg[1] || 0).toFixed(2)} · 15 分钟 ${Number(loadavg[2] || 0).toFixed(2)}`;
    stat('uptimeSub').textContent = `已运行 ${formatUptime(data.uptime)} · ${data.processCount ?? 0} 个进程`;
    stat('uptimeSub').title = `启动于 ${formatDateTime(data.bootTime)}`;

    cpuChart.push(cpuPct);
    memChart.push(memPct);
    container.querySelector('[data-chart-value="cpu"]').textContent = formatPercent(cpuPct);
    container.querySelector('[data-chart-value="mem"]').textContent = formatPercent(memPct);

    updatedEl.textContent = `更新于 ${formatClockTime(new Date(), true)}`;
  }

  function renderProcesses() {
    const query = filterText.trim().toLowerCase();
    const visible = query
      ? processes.filter((proc) => (
        String(proc.pid).includes(query)
        || String(proc.user || '').toLowerCase().includes(query)
        || String(proc.comm || '').toLowerCase().includes(query)
        || String(proc.args || '').toLowerCase().includes(query)
      ))
      : processes;

    procCountEl.textContent = visible.length === processes.length
      ? `${processTotal} 个`
      : `${visible.length} / ${processTotal} 个`;
    procCountEl.title = `当前显示 ${visible.length} 个，共 ${processTotal} 个进程（最多展示 ${processes.length} 个）`;

    if (visible.length === 0) {
      procBody.innerHTML = `<tr><td colspan="9" class="proc-empty-cell">${processes.length ? '没有匹配的进程' : '暂无进程数据'}</td></tr>`;
      return;
    }

    procBody.innerHTML = visible.map((proc) => {
      const cpuClass = proc.cpu >= 80 ? 'hot' : proc.cpu >= 30 ? 'warm' : '';
      const memClass = proc.mem >= 50 ? 'hot' : proc.mem >= 20 ? 'warm' : '';
      const commandText = proc.args || proc.comm;
      return `
        <tr data-pid="${proc.pid}">
          <td class="proc-pid">${proc.pid}</td>
          <td class="proc-user col-user" title="${escapeHtml(proc.user)}">${escapeHtml(proc.user)}</td>
          <td class="num ${cpuClass}">${Number(proc.cpu).toFixed(1)}</td>
          <td class="num ${memClass}">${Number(proc.mem).toFixed(1)}</td>
          <td class="num col-rss">${formatBytes(proc.rssKb * 1024)}</td>
          <td class="col-stat">${escapeHtml(proc.stat)}</td>
          <td class="col-time">${escapeHtml(proc.elapsed)}</td>
          <td class="proc-cmd" title="${escapeHtml(commandText)}">${escapeHtml(commandText)}</td>
          <td class="col-act">
            <button type="button" class="row-btn danger proc-kill" data-pid="${proc.pid}" title="结束进程 (SIGTERM)" aria-label="结束进程 ${proc.pid}">
              <span class="material-symbols-rounded">close</span>
            </button>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function loadProcesses() {
    if (processBusy || destroyed) return;
    processBusy = true;
    const seq = ++processSeq;
    const sort = currentSort;
    try {
      const data = await api.processes({ sort, limit: 200 });
      if (destroyed || seq !== processSeq || sort !== currentSort) return;
      processes = data.processes || [];
      processTotal = data.total ?? processes.length;
      lastProcessAt = Date.now();
      renderProcesses();
    } catch (error) {
      if (destroyed || seq !== processSeq) return;
      lastProcessAt = Date.now();
      if (!processes.length) {
        procBody.innerHTML = `<tr><td colspan="9" class="proc-empty-cell">${escapeHtml(errorMessage(error, '无法获取进程列表'))}</td></tr>`;
      }
      if (!errorNotified) {
        errorNotified = true;
        toast(errorMessage(error, '获取进程列表失败'), 2);
      }
    } finally {
      processBusy = false;
    }
  }

  async function loadSystem() {
    if (systemBusy || destroyed) return;
    systemBusy = true;
    try {
      const data = await api.system();
      if (destroyed) return;
      renderSystem(data);
      setOfflineState(false);
      errorNotified = false;
    } catch (error) {
      if (destroyed) return;
      setOfflineState(true);
      updatedEl.textContent = `刷新失败：${errorMessage(error, '无法连接服务器')}`;
      if (!errorNotified) {
        errorNotified = true;
        toast(errorMessage(error, '获取系统信息失败'), 2);
      }
    } finally {
      systemBusy = false;
    }
  }

  function tick(force = false) {
    if (destroyed) return;
    if (!force && (!autoRefresh || !isWindowVisible())) return;
    if (force) refreshBtn.classList.add('spinning');
    // 进程列表需要 fork ps，开销较大：自动刷新时每 4 秒一次即可
    const needProcesses = force || Date.now() - lastProcessAt >= 3900;
    Promise.allSettled([loadSystem(), needProcesses ? loadProcesses() : null]).finally(() => {
      if (!destroyed) refreshBtn.classList.remove('spinning');
    });
  }

  refreshBtn.addEventListener('click', () => tick(true));

  autoInput.addEventListener('change', () => {
    autoRefresh = autoInput.checked;
    if (autoRefresh) tick(true);
  });

  let filterTimer = null;
  filterEl.addEventListener('input', () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
      filterText = filterEl.value;
      renderProcesses();
    }, 80);
  });

  const handlePrefsChanged = () => {
    cpuChart.invalidateTheme();
    memChart.invalidateTheme();
  };
  window.addEventListener('webde:prefs-changed', handlePrefsChanged);

  sortEl.addEventListener('change', () => {
    currentSort = sortEl.value;
    loadProcesses();
  });

  procBody.addEventListener('click', async (event) => {
    const button = event.target.closest('.proc-kill');
    if (!button) return;
    const pid = Number(button.dataset.pid);
    const proc = processes.find((item) => item.pid === pid);
    if (!proc) return;
    const ok = await confirmDialog(
      `确定向进程 “${proc.comm}” (PID ${pid}) 发送终止信号 SIGTERM 吗？`,
      { title: '结束进程', icon: 3, okText: '结束进程', danger: true },
    );
    if (!ok || destroyed) return;
    try {
      await api.killProcess(pid, 'SIGTERM');
      if (destroyed) return;
      toast(`已向进程 ${pid} 发送 SIGTERM`, 1);
      await loadProcesses();
      loadSystem();
    } catch (error) {
      if (!destroyed) toast(errorMessage(error, '无法结束进程'), 2);
    }
  });

  scrollEl.addEventListener('dragstart', (event) => event.preventDefault());

  ctx.onFocus(() => {
    if (!destroyed) {
      loadSystem();
      if (Date.now() - lastProcessAt > 4000) loadProcesses();
    }
  });

  function stop() {
    destroyed = true;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    clearTimeout(filterTimer);
    window.removeEventListener('webde:prefs-changed', handlePrefsChanged);
    cpuChart.destroy();
    memChart.destroy();
  }

  ctx.onClose(stop);

  tick(true);
  tickTimer = setInterval(() => tick(false), 2000);

  return stop;
}

export default {
  id: 'monitor',
  name: '系统监视器',
  description: '实时查看 CPU、内存、磁盘与进程',
  icon: 'monitoring',
  color: '#4285F4',
  singleton: true,
  defaultSize: { width: 1000, height: 640 },
  minSize: { width: 460, height: 320 },
  mount,
};
