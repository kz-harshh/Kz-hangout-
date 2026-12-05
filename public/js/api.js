export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api(method, path, body, options = {}) {
  const headers = { ...(options.headers || {}) };
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError('Network error — server reachable hai?', 0, null);
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 300) }; }
  }
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data);
  }
  return data;
}

export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText || 'null'); } catch { data = null; }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data?.error || `Upload failed (${xhr.status})`, xhr.status, data));
    };
    xhr.onerror = () => reject(new ApiError('Upload failed — connection lost.', 0, null));
    xhr.send(form);
  });
}

/**
 * Opens the SSE stream and reconnects automatically. Returns a closer.
 */
export function connectEvents(handlers) {
  let source = null;
  let closed = false;
  let retry = 1000;
  let timer = null;

  function open() {
    if (closed) return;
    source = new EventSource('/api/events');
    const names = ['ready', 'message:new', 'message:update', 'message:delete', 'reaction', 'typing', 'presence',
      'dm:new', 'guild:new', 'guild:update', 'guild:remove', 'user:update', 'friend:refresh'];
    for (const name of names) {
      source.addEventListener(name, (event) => {
        let data = null;
        try { data = JSON.parse(event.data); } catch { return; }
        handlers[name]?.(data);
      });
    }
    source.onopen = () => {
      retry = 1000;
      handlers.open?.();
    };
    source.onerror = () => {
      handlers.error?.();
      if (source) source.close();
      source = null;
      if (closed) return;
      clearTimeout(timer);
      timer = setTimeout(open, retry);
      retry = Math.min(15000, retry * 1.7);
    };
  }

  open();
  return () => {
    closed = true;
    clearTimeout(timer);
    if (source) source.close();
  };
}
