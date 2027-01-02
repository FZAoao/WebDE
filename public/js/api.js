export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let csrfToken = '';

async function request(method, url, body, { signal, skipAuthEvent = false } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  };
  if (csrfToken) options.headers['X-CSRF-Token'] = csrfToken;
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('无法连接到服务器，请检查服务是否正在运行', 0);
  }

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const message = payload?.error || `请求失败（HTTP ${response.status}）`;
    if (response.status === 401 && !skipAuthEvent) {
      window.dispatchEvent(new CustomEvent('webde:unauthorized'));
    }
    throw new ApiError(message, response.status);
  }
  return payload;
}

export const api = {
  async session() {
    const payload = await request('GET', '/api/session', undefined, { skipAuthEvent: true });
    csrfToken = payload?.csrf || '';
    return payload;
  },
  async login(password) {
    const payload = await request('POST', '/api/login', { password }, { skipAuthEvent: true });
    csrfToken = payload?.csrf || '';
    return payload;
  },
  async logout() {
    const payload = await request('POST', '/api/logout', undefined, { skipAuthEvent: true });
    csrfToken = '';
    return payload;
  },
  system() {
    return request('GET', '/api/system');
  },
  processes({ sort = 'cpu', limit = 200 } = {}) {
    const params = new URLSearchParams({ sort, limit: String(limit) });
    return request('GET', `/api/processes?${params.toString()}`);
  },
  killProcess(pid, signal = 'SIGTERM') {
    return request('POST', '/api/processes/kill', { pid, signal });
  },
  exec(command, cwd, { signal, timeout } = {}) {
    return request('POST', '/api/exec', { command, cwd, timeout }, { signal });
  },
  list(path) {
    const params = new URLSearchParams({ path: path || '' });
    return request('GET', `/api/files?${params.toString()}`);
  },
  readFile(path) {
    const params = new URLSearchParams({ path });
    return request('GET', `/api/file?${params.toString()}`);
  },
  writeFile(path, content) {
    return request('POST', '/api/file', { path, content });
  },
  mkdir(path) {
    return request('POST', '/api/mkdir', { path });
  },
  rename(from, to) {
    return request('POST', '/api/rename', { from, to });
  },
  remove(path) {
    return request('POST', '/api/delete', { path });
  },
  upload(path, name, data) {
    return request('POST', '/api/upload', { path, name, data });
  },
  downloadUrl(path, inline = false) {
    const params = new URLSearchParams({ path });
    if (inline) params.set('inline', '1');
    return `/api/download?${params.toString()}`;
  },
  dirSize(path, { signal } = {}) {
    const params = new URLSearchParams({ path });
    return request('GET', `/api/du?${params.toString()}`, undefined, { signal });
  },
  /**
   * Build a ZIP archive of the given paths and trigger a browser download.
   * The response is binary, so fetch it manually and hand a blob URL to the
   * browser — this keeps the CSRF header and surfaces server errors as
   * proper API errors instead of navigating to an error page.
   */
  async downloadArchive(paths, { base, name } = {}) {
    const headers = { Accept: 'application/zip' };
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    let response;
    try {
      response = await fetch('/api/archive', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths, base, name }),
      });
    } catch {
      throw new ApiError('无法连接到服务器，请检查服务是否正在运行', 0);
    }
    if (!response.ok) {
      let message = `打包失败（HTTP ${response.status}）`;
      try {
        const payload = await response.json();
        if (payload?.error) message = payload.error;
      } catch {
        /* ignore */
      }
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent('webde:unauthorized'));
      }
      throw new ApiError(message, response.status);
    }
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const asciiMatch = /filename="([^"]+)"/i.exec(disposition);
    let filename = 'archive.zip';
    if (utf8Match) {
      try { filename = decodeURIComponent(utf8Match[1]); } catch { /* keep default */ }
    } else if (asciiMatch) {
      filename = asciiMatch[1];
    }
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  },
};

export async function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new ApiError('读取文件失败', 0));
    reader.readAsDataURL(file);
  });
}
