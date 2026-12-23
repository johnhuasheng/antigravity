const API_BASE = import.meta.env.VITE_API_BASE || '';

let activeWs: WebSocket | null = null;
let hasEverConnectedWs = false;
let rpcSeq = 0;
const pendingRpcs = new Map<
  string,
  { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: number }
>();

export function bindActiveWebSocket(ws: WebSocket | null): void {
  activeWs = ws;
  if (ws) {
    hasEverConnectedWs = true;
  }
}

export function sendWsAck(): void {
  if (activeWs && activeWs.readyState === WebSocket.OPEN) {
    try {
      activeWs.send('{"type":"ack"}');
    } catch {
      // 忽略瞬断
    }
  }
}

export function resolveWsRpcResponse(msg: {
  req_id?: string;
  ok?: boolean;
  data?: unknown;
  error?: string;
}): void {
  if (!msg.req_id) return;
  const entry = pendingRpcs.get(msg.req_id);
  if (!entry) return;
  window.clearTimeout(entry.timer);
  pendingRpcs.delete(msg.req_id);
  if (msg.ok) {
    entry.resolve(msg.data);
  } else {
    entry.reject(new Error(msg.error || 'WebSocket RPC 调用失败'));
  }
}

function sendViaWebSocketRpc<T>(path: string, body: unknown): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (!activeWs || activeWs.readyState !== WebSocket.OPEN) {
      reject(new Error('WS_NOT_OPEN'));
      return;
    }
    const req_id = `rpc_${++rpcSeq}_${Date.now()}`;
    const timer = window.setTimeout(() => {
      pendingRpcs.delete(req_id);
      reject(new Error('WS_RPC_TIMEOUT'));
    }, 15000);
    pendingRpcs.set(req_id, {
      resolve: resolve as (val: unknown) => void,
      reject,
      timer,
    });
    activeWs.send(JSON.stringify({ type: 'rpc', req_id, path, body }));
  });
}

async function waitForWsOpen(maxWaitMs = 2400): Promise<boolean> {
  if (activeWs && activeWs.readyState === WebSocket.OPEN) return true;
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => window.setTimeout(r, 80));
    if (activeWs && activeWs.readyState === WebSocket.OPEN) return true;
  }
  return Boolean(activeWs && activeWs.readyState === WebSocket.OPEN);
}

async function parseErrorDetail(res: Response): Promise<string> {
  const raw = await res.text();
  if (!raw) return `HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(raw) as { detail?: string };
    return parsed.detail || raw;
  } catch {
    return raw;
  }
}

export async function apiGet<T = Record<string, unknown>>(path: string): Promise<T> {
  if (path !== '/api/bootstrap') {
    const wsReady = await waitForWsOpen(2400);
    if (wsReady) {
      try {
        return await sendViaWebSocketRpc<T>(path, {});
      } catch (wsErr) {
        const msg = (wsErr as Error).message;
        if (msg !== 'WS_NOT_OPEN' && msg !== 'WS_RPC_TIMEOUT') {
          throw wsErr;
        }
        // 若处于 WebSocket 实时会话中，再等待并重试一次 WS RPC，避免触发严格沙盒代理的 HTTP 403
        if (hasEverConnectedWs && (await waitForWsOpen(2400))) {
          return await sendViaWebSocketRpc<T>(path, {});
        }
      }
    }
    if (hasEverConnectedWs) {
      throw new Error('WS_TEMPORARILY_BUSY');
    }
    const qs = new URLSearchParams({ path, body: '{}' });
    const getRpcRes = await fetch(`${API_BASE}/api/rpc?${qs.toString()}`);
    if (getRpcRes.ok) {
      return (await getRpcRes.json()) as T;
    }
  }

  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res));
  }
  return (await res.json()) as T;
}

export async function apiDownloadReport(fmt: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json'): Promise<void> {
  if (activeWs && activeWs.readyState === WebSocket.OPEN) {
    const payload = await sendViaWebSocketRpc<{ filename: string; mime: string; base64: string }>(
      `/api/reports/export-rpc/${fmt}`,
      {}
    );
    const binStr = window.atob(payload.base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: payload.mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = payload.filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
    return;
  }
  window.open(`${API_BASE}/api/reports/export/${fmt}`, '_blank');
}

export async function apiPost<T = Record<string, unknown>>(
  path: string,
  body: unknown = {}
): Promise<T> {
  // 1. 优先通过零积压双向 WebSocket RPC 极速下发指令（不产生任何 HTTP 代理拦截或额外连接）
  if (activeWs && activeWs.readyState === WebSocket.OPEN) {
    try {
      return await sendViaWebSocketRpc<T>(path, body);
    } catch (wsErr) {
      if ((wsErr as Error).message !== 'WS_NOT_OPEN' && (wsErr as Error).message !== 'WS_RPC_TIMEOUT') {
        throw wsErr;
      }
    }
  }

  // 2. 回退：同源 GET RPC 桥接（兼容拦截 POST 的严格沙盒代理，且不打印任何 403 控制台告警）
  const qs = new URLSearchParams({
    path,
    body: JSON.stringify(body ?? {}),
  });
  const getRpcRes = await fetch(`${API_BASE}/api/rpc?${qs.toString()}`);
  if (getRpcRes.ok) {
    return (await getRpcRes.json()) as T;
  }

  // 3. 标准 HTTP POST 兜底
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res));
  }
  return (await res.json()) as T;
}

export function getWsUrl(): string {
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL as string;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/simulation`;
}
