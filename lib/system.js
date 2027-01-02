import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import { config } from './config.js';
import { HttpError } from './http.js';

const execFileAsync = promisify(execFile);

let lastCpuSnapshot = null;
let lastCpuPercent = 0;
let lastCpuAt = 0;

function snapshotCpu() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const key of Object.keys(cpu.times)) total += cpu.times[key];
    idle += cpu.times.idle;
  }
  return { idle, total };
}

lastCpuSnapshot = snapshotCpu();

function sampleCpuPercent() {
  const now = Date.now();
  if (now - lastCpuAt < 400) return lastCpuPercent;
  const current = snapshotCpu();
  const idleDelta = current.idle - lastCpuSnapshot.idle;
  const totalDelta = current.total - lastCpuSnapshot.total;
  lastCpuSnapshot = current;
  lastCpuAt = now;
  if (totalDelta <= 0) return lastCpuPercent;
  const percent = 100 * (1 - idleDelta / totalDelta);
  lastCpuPercent = Math.round(Math.min(100, Math.max(0, percent)) * 10) / 10;
  return lastCpuPercent;
}

function readMeminfo() {
  try {
    const text = fs.readFileSync('/proc/meminfo', 'utf8');
    const values = {};
    for (const line of text.split('\n')) {
      const match = /^(\w+):\s+(\d+)/.exec(line);
      if (match) values[match[1]] = Number(match[2]) * 1024;
    }
    return values;
  } catch {
    return null;
  }
}

function getMemory() {
  const total = os.totalmem();
  const free = os.freemem();
  const info = readMeminfo();
  const available = Math.min(total, info?.MemAvailable ?? free);
  const used = Math.max(0, total - available);
  const percent = total > 0 ? Math.round((used / total) * 1000) / 10 : 0;
  const swapTotal = info?.SwapTotal ?? 0;
  const swapFree = info?.SwapFree ?? 0;
  const swapUsed = Math.max(0, swapTotal - swapFree);
  return {
    total,
    free,
    available,
    used,
    percent,
    buffers: info?.Buffers ?? 0,
    cached: info?.Cached ?? 0,
    swapTotal,
    swapUsed,
    swapPercent: swapTotal > 0 ? Math.round((swapUsed / swapTotal) * 1000) / 10 : 0,
  };
}

let diskCache = { at: 0, disks: [] };
let diskInFlight = null;

function fallbackRootDisk() {
  try {
    const stat = fs.statfsSync(config.root);
    const size = stat.blocks * stat.bsize;
    const avail = stat.bavail * stat.bsize;
    const used = Math.max(0, size - stat.bfree * stat.bsize);
    const percent = size > 0 ? Math.round((used / size) * 1000) / 10 : 0;
    return [{ fs: config.root, mount: config.root, size, used, avail, percent }];
  } catch {
    return [];
  }
}

async function getDisks() {
  const now = Date.now();
  if (now - diskCache.at < 5000) return diskCache.disks;
  if (diskInFlight) return diskInFlight;

  diskInFlight = (async () => {
    let disks = [];
    try {
      const { stdout: output } = await execFileAsync('df', ['-kP'], {
        encoding: 'utf8',
        timeout: 3000,
      });
      const lines = output.trim().split('\n').slice(1);
      const seenMounts = new Set();
      for (const line of lines) {
        const match = /^(.+?)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s+(.+)$/.exec(line.trim());
        if (!match) continue;
        const device = match[1];
        const mount = match[6];
        const keep = device.startsWith('/dev/') || mount === '/' || mount === config.root;
        if (!keep || seenMounts.has(mount)) continue;
        if (mount.startsWith('/snap/') || mount.startsWith('/sys/') || mount.startsWith('/proc/') || mount.startsWith('/dev/')) {
          continue;
        }
        seenMounts.add(mount);
        disks.push({
          fs: device,
          mount,
          size: Number(match[2]) * 1024,
          used: Number(match[3]) * 1024,
          avail: Number(match[4]) * 1024,
          percent: Number(match[5]),
        });
      }
    } catch {
      disks = [];
    }
    if (disks.length === 0) disks = fallbackRootDisk();
    disks = disks.slice(0, 24);
    diskCache = { at: Date.now(), disks };
    return disks;
  })().finally(() => {
    diskInFlight = null;
  });

  return diskInFlight;
}

function getNetwork() {
  const interfaces = os.networkInterfaces();
  const result = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const address of addresses || []) {
      result.push({
        name,
        address: address.address,
        family: address.family,
        mac: address.mac,
        netmask: address.netmask,
        cidr: address.cidr,
        internal: address.internal,
      });
    }
  }
  return result;
}

function countProcesses() {
  try {
    let count = 0;
    for (const name of fs.readdirSync('/proc')) {
      if (/^\d+$/.test(name)) count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

export async function getSystemInfo() {
  const cpus = os.cpus();
  const memory = getMemory();
  const loadavg = os.loadavg().map((n) => Math.round(n * 100) / 100);
  const uptime = os.uptime();
  const disks = await getDisks();
  return {
    hostname: os.hostname(),
    platform: os.platform(),
    type: os.type(),
    release: os.release(),
    arch: os.arch(),
    node: process.version,
    user: config.user,
    home: os.homedir(),
    root: config.root,
    uptime: Math.round(uptime),
    bootTime: Date.now() - uptime * 1000,
    loadavg,
    cpu: {
      model: cpus[0]?.model?.trim() || 'Unknown CPU',
      cores: cpus.length,
      percent: sampleCpuPercent(),
    },
    memory,
    disks,
    network: getNetwork(),
    processCount: countProcesses(),
    panel: { version: config.version },
  };
}

const PROCESS_SORTS = {
  cpu: '-pcpu',
  mem: '-pmem',
  rss: '-rss',
  pid: 'pid',
};

export async function listProcesses({ sort = 'cpu', limit = 200 } = {}) {
  const sortKey = Object.hasOwn(PROCESS_SORTS, sort) ? sort : 'cpu';
  const maxRows = Math.min(Math.max(Number.parseInt(limit, 10) || 200, 1), 500);
  let output;
  try {
    const result = await execFileAsync(
      'ps',
      ['-ww', '-eo', 'pid=,ppid=,user=,pcpu=,pmem=,rss=,stat=,etime=,comm=,args=', `--sort=${PROCESS_SORTS[sortKey]}`],
      { encoding: 'utf8', timeout: 4000, maxBuffer: 8 * 1024 * 1024 },
    );
    output = result.stdout;
  } catch (error) {
    throw new HttpError(500, `无法获取进程列表：${error.message || 'ps 命令失败'}`);
  }

  const processes = [];
  let total = 0;
  const pattern = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/;
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    total += 1;
    const match = pattern.exec(line);
    if (!match) continue;
    processes.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      user: match[3],
      cpu: Number(match[4]),
      mem: Number(match[5]),
      rssKb: Number(match[6]),
      stat: match[7],
      elapsed: match[8],
      comm: match[9],
      args: (match[10] || match[9]).slice(0, 2000),
    });
    if (processes.length >= maxRows) break;
  }
  return { processes, total, shown: processes.length, sort: sortKey };
}

const ALLOWED_SIGNALS = new Set(['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGHUP', 'SIGSTOP', 'SIGCONT']);

export function killProcess(pidInput, signalInput = 'SIGTERM') {
  const pid = Number(pidInput);
  if (!Number.isInteger(pid) || pid <= 1) throw new HttpError(400, 'PID 无效');
  if (pid === process.pid || pid === process.ppid) {
    throw new HttpError(403, '不能结束面板自身的进程');
  }
  const signal = String(signalInput || 'SIGTERM').toUpperCase();
  if (!ALLOWED_SIGNALS.has(signal)) throw new HttpError(400, '不支持的信令');
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (error.code === 'ESRCH') throw new HttpError(404, '进程不存在或已退出');
    if (error.code === 'EPERM') throw new HttpError(403, '权限不足，无法结束该进程');
    throw error;
  }
  return { pid, signal };
}
