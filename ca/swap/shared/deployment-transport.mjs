import { http } from 'viem';

// Deployment/readback only. Some public RPCs limit bursts even for sequential
// contract checks; keep the existing transport unchanged on other chains.
export function deploymentTransport(profile) {
  let next = 0;
  const interval = profile.requestIntervalMs ?? 0;
  return http(profile.rpc, { retryCount: 0, timeout: 30000,
    ...(interval ? { fetchFn: async (...args) => {
      const wait = Math.max(0, next - Date.now());next = Math.max(next, Date.now()) + interval;
      await new Promise((resolve) => setTimeout(resolve, wait));
      return fetch(...args);
    } } : {}),
  });
}
