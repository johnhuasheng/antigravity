/// <reference lib="webworker" />
/**
 * TrafficFlow Pro 后台 Web Worker：
 * 1. 立即转发高优先级控制响应 (pong / rpc_res)，确保传输延迟与按钮点击毫秒级零积压响应；
 * 2. 对高频 3D 状态帧 (sim_frame) 采用最新帧合并节流 (Latest-Frame-Wins)，彻底杜绝软件渲染环境下的消息队列积压。
 */

let latestSimFrame: Record<string, unknown> | null = null;
let flushScheduled = false;

function scheduleSimFrameFlush() {
  if (flushScheduled) return;
  flushScheduled = true;
  setTimeout(() => {
    flushScheduled = false;
    if (latestSimFrame) {
      self.postMessage(latestSimFrame);
      latestSimFrame = null;
    }
  }, 45);
}

self.onmessage = (ev: MessageEvent<string>) => {
  try {
    const parsed = JSON.parse(ev.data) as Record<string, unknown>;
    if (!parsed) return;

    if (parsed.type === 'pong' || parsed.type === 'rpc_res') {
      self.postMessage(parsed);
      return;
    }

    if (parsed.type === 'sim_frame') {
      latestSimFrame = parsed;
      scheduleSimFrameFlush();
      return;
    }

    self.postMessage(parsed);
  } catch {
    // 忽略畸形帧
  }
};
