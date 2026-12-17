/**
 * 给请求信号叠加超时，避免轮询请求挂死占住后续调度。
 * 浏览器不支持 AbortSignal.any / timeout 时退回原信号，不影响主流程。
 */
export const withTimeout = (signal: AbortSignal, timeoutMs = 15_000): AbortSignal => {
  if (typeof AbortSignal.timeout !== "function") return signal;
  const timeout = AbortSignal.timeout(timeoutMs);
  return typeof AbortSignal.any === "function" ? AbortSignal.any([signal, timeout]) : signal;
};
