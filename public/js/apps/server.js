import { api } from '../api.js';
import { toast } from '../ui.js';
import { createSpinnerSvg } from '../motion.js';
import {
  escapeHtml,
  formatBytes,
  formatUptime,
  formatDateTime,
  formatPercent,
  clamp,
  errorMessage,
} from '../utils.js';

function meterClass(percent) {
  if (percent >= 90) return 'danger';
  if (percent >= 70) return 'warn';
  return '';
}

function kvRow(label, value, { mono = false, title = '' } = {}) {
  const cls = mono ? 'kv-value mono' : 'kv-value';
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
  return `<div class="kv-row"><dt>${escapeHtml(label)}</dt><dd class="${cls}"${titleAttr}>${escapeHtml(value)}</dd></div>`;
}

function mount(container, ctx) {
  const session = ctx.session || {};
  let destroyed = false;
  let loading = false;
  let lastLoadedAt = 0;

  container.innerHTML = `
    <div class="server-app">
      <div class="monitor-toolbar server-toolbar">
        <div class="monitor-heading">
          <span class="material-symbols-rounded server-heading-icon" aria-hidden="true">dns</span>
          <span>服务器信息</span>
          <small class="server-updated"></small>
        </div>
        <div class="monitor-controls">
          <button type="button" class="tool-btn server-refresh" title="刷新信息">
            <span class="material-symbols-rounded" aria-hidden="true">refresh</span><span>刷新</span>
          </button>
        </div>
      </div>
      <div class="server-scroll">
        <div class="server-content">
          <div class="server-loading">${createSpinnerSvg('m3-spinner m3-spinner-md m3-spinner-google')}<span>正在获取服务器信息...</span></div>
        </div>
      </div>
    </div>
  `;

  const contentEl = container.querySelector('.server-content');
  const refreshBtn = container.querySelector('.server-refresh');
  const updatedEl = container.querySelector('.server-updated');

  function render(data) {
    const memory = data.memory || {};
    const cpu = data.cpu || {};
    const disks = data.disks || [];
    const network = data.network || [];
    const loadavg = data.loadavg || [0, 0, 0];
    const rootDisk = disks.find((disk) => disk.mount === data.root) || disks.find((disk) => disk.mount === '/') || disks[0];

    const networkHtml = network.length
      ? network.map((item) => `
          <div class="net-row">
            <span class="net-name">${escapeHtml(item.name)}</span>
            <span class="net-family ${item.family === 'IPv4' ? 'v4' : 'v6'}">${escapeHtml(item.family)}</span>
            <span class="net-address mono">${escapeHtml(item.address)}</span>
            <span class="net-cidr mono">${escapeHtml(item.cidr || '')}</span>
            <span class="net-mac mono">${escapeHtml(item.mac || '')}</span>
            ${item.internal ? '<span class="badge">内部</span>' : ''}
          </div>
        `).join('')
      : '<div class="server-empty">未发现网络接口</div>';

    const diskHtml = disks.length
      ? disks.map((disk) => {
        const percent = clamp(Number(disk.percent) || 0, 0, 100);
        return `
          <div class="disk-row">
            <div class="disk-info">
              <div class="disk-main">
                <span class="material-symbols-rounded" aria-hidden="true">hard_drive</span>
                <strong class="mono">${escapeHtml(disk.mount)}</strong>
                <span class="disk-device mono">${escapeHtml(disk.fs)}</span>
              </div>
              <div class="disk-usage">
                <span>${formatBytes(disk.used)} / ${formatBytes(disk.size)}</span>
                <span class="disk-avail">可用 ${formatBytes(disk.avail)}</span>
              </div>
            </div>
            <div class="disk-bar">
              <div class="meter"><span class="${meterClass(percent)}" style="width:${percent}%"></span></div>
              <span class="disk-percent">${formatPercent(percent)}</span>
            </div>
          </div>
        `;
      }).join('')
      : '<div class="server-empty">未发现磁盘分区</div>';

    contentEl.innerHTML = `
      <div class="server-hero">
        <div class="server-hero-icon"><span class="material-symbols-rounded" aria-hidden="true">dns</span></div>
        <div class="server-hero-text">
          <h2>${escapeHtml(data.hostname || '未知主机')}</h2>
          <p>${escapeHtml(data.type || data.platform || '')} ${escapeHtml(data.release || '')} · ${escapeHtml(data.arch || '')}</p>
        </div>
        <div class="server-hero-badges">
          <span class="hero-badge"><span class="material-symbols-rounded" aria-hidden="true">person</span> ${escapeHtml(data.user || session.user || '')}</span>
          <span class="hero-badge"><span class="material-symbols-rounded" aria-hidden="true">schedule</span> 已运行 ${escapeHtml(formatUptime(data.uptime))}</span>
        </div>
      </div>

      <div class="server-grid">
        <section class="server-card">
          <h3><span class="material-symbols-rounded" aria-hidden="true">computer</span>系统信息</h3>
          <dl class="kv-list">
            ${kvRow('主机名', data.hostname || '-', { mono: true })}
            ${kvRow('操作系统', `${data.type || ''} ${data.release || ''}`.trim() || '-')}
            ${kvRow('内核版本', data.release || '-', { mono: true })}
            ${kvRow('系统架构', data.arch || '-', { mono: true })}
            ${kvRow('Node.js', data.node || '-', { mono: true })}
            ${kvRow('启动时间', formatDateTime(data.bootTime))}
            ${kvRow('平均负载', loadavg.map((n) => Number(n).toFixed(2)).join(' / '), { mono: true, title: '1 分钟 / 5 分钟 / 15 分钟' })}
            ${kvRow('进程数量', `${data.processCount ?? 0} 个`)}
            ${kvRow('登录用户', data.user || '-', { mono: true })}
            ${kvRow('面板根目录', data.root || '-', { mono: true, title: data.root })}
          </dl>
        </section>

        <section class="server-card">
          <h3><span class="material-symbols-rounded" aria-hidden="true">memory</span>处理器与内存</h3>
          <dl class="kv-list">
            ${kvRow('处理器', cpu.model || '-', { title: cpu.model })}
            ${kvRow('核心数量', `${cpu.cores ?? '-'} 核`)}
            ${kvRow('当前 CPU', formatPercent(cpu.percent))}
          </dl>
          <div class="server-bar-block">
            <div class="server-bar-head"><span>内存使用</span><strong>${formatPercent(memory.percent)}</strong></div>
            <div class="meter"><span class="${meterClass(memory.percent)}" style="width:${clamp(memory.percent || 0, 0, 100)}%"></span></div>
            <div class="server-bar-sub">
              <span>已用 ${formatBytes(memory.used)}</span>
              <span>可用 ${formatBytes(memory.available)}</span>
              <span>共 ${formatBytes(memory.total)}</span>
            </div>
          </div>
          <div class="server-bar-block">
            <div class="server-bar-head"><span>交换分区 (Swap)</span><strong>${memory.swapTotal > 0 ? formatPercent(memory.swapPercent) : '未启用'}</strong></div>
            <div class="meter"><span class="${meterClass(memory.swapPercent)}" style="width:${memory.swapTotal > 0 ? clamp(memory.swapPercent || 0, 0, 100) : 0}%"></span></div>
            <div class="server-bar-sub">
              <span>已用 ${formatBytes(memory.swapUsed || 0)}</span>
              <span>共 ${formatBytes(memory.swapTotal || 0)}</span>
            </div>
          </div>
          ${rootDisk ? `
            <div class="server-bar-block">
              <div class="server-bar-head"><span>根磁盘 (${escapeHtml(rootDisk.mount)})</span><strong>${formatPercent(rootDisk.percent)}</strong></div>
              <div class="meter"><span class="${meterClass(rootDisk.percent)}" style="width:${clamp(rootDisk.percent || 0, 0, 100)}%"></span></div>
              <div class="server-bar-sub">
                <span>已用 ${formatBytes(rootDisk.used)}</span>
                <span>可用 ${formatBytes(rootDisk.avail)}</span>
                <span>共 ${formatBytes(rootDisk.size)}</span>
              </div>
            </div>
          ` : ''}
        </section>

        <section class="server-card server-card-wide">
          <h3><span class="material-symbols-rounded" aria-hidden="true">hard_drive</span>磁盘分区</h3>
          <div class="disk-list">${diskHtml}</div>
        </section>

        <section class="server-card server-card-wide">
          <h3><span class="material-symbols-rounded" aria-hidden="true">lan</span>网络接口</h3>
          <div class="net-list">${networkHtml}</div>
        </section>

        <section class="server-card server-card-wide server-about">
          <h3><span class="material-symbols-rounded" aria-hidden="true">info</span>关于 WebDE</h3>
          <div class="about-grid">
            <div><span>面板版本</span><strong>WebDE v${escapeHtml(data.panel?.version || session.version || '1.0.0')}</strong></div>
            <div><span>设计规范</span><strong>Google Material Design 3</strong></div>
            <div><span>面板根目录</span><strong class="mono">${escapeHtml(data.root || '-')}</strong></div>
            <div><span>当前时间</span><strong>${escapeHtml(formatDateTime(Date.now(), true))}</strong></div>
          </div>
          <p class="server-about-note">WebDE 是一个运行在 Web 上、具备 Linux 桌面体验的服务器面板。所有操作均通过已认证的会话与本地服务端 API 完成，请妥善保管访问密码。</p>
        </section>
      </div>
    `;
  }

  async function load(manual = false) {
    if (loading || destroyed) return;
    loading = true;
    refreshBtn.classList.add('spinning');
    try {
      const data = await api.system();
      if (destroyed) return;
      render(data);
      lastLoadedAt = Date.now();
      updatedEl.textContent = `更新于 ${formatDateTime(Date.now(), true)}`;
      if (manual) toast('已刷新', 1);
    } catch (error) {
      if (destroyed) return;
      if (!contentEl.querySelector('.server-hero')) {
        contentEl.innerHTML = `
          <div class="server-error">
            <span class="material-symbols-rounded" aria-hidden="true">cloud_off</span>
            <p>${escapeHtml(errorMessage(error, '无法获取服务器信息'))}</p>
            <button type="button" class="tool-btn server-retry"><span class="material-symbols-rounded">refresh</span><span>重试</span></button>
          </div>
        `;
        contentEl.querySelector('.server-retry')?.addEventListener('click', () => load());
      }
      toast(errorMessage(error, '无法获取服务器信息'), 2);
    } finally {
      loading = false;
      if (!destroyed) refreshBtn.classList.remove('spinning');
    }
  }

  refreshBtn.addEventListener('click', () => load(true));
  ctx.onFocus(() => {
    // 聚焦时仅在数据超过 10 秒后刷新，避免频繁切换窗口导致重复请求与整页重绘
    if (!destroyed && Date.now() - lastLoadedAt > 10000) load();
  });
  ctx.onClose(() => {
    destroyed = true;
  });

  load();

  return () => {
    destroyed = true;
  };
}

export default {
  id: 'server',
  name: '服务器信息',
  description: '查看操作系统、硬件、磁盘与网络概况',
  icon: 'dns',
  color: '#EA4335',
  singleton: true,
  defaultSize: { width: 960, height: 640 },
  minSize: { width: 460, height: 320 },
  mount,
};
