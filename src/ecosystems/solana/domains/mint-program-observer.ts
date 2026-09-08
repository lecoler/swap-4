import { isSolanaToken2022MintLite } from './mint-program';
import type { SolanaToken } from './types';

const MINT_PROGRAM_RETRY_MS = 3_000;

/** Resolves selected mint programs, pauses retries in the background and cancels on selection change. */
export function observeMintPrograms(tokens: SolanaToken[], publish: (token: SolanaToken) => void): () => void {
  let active = true;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const paused = new Set<() => void>();
  const resume = () => {
    if (document.visibilityState === 'hidden') return;
    for (const retry of paused) retry();
    paused.clear();
  };
  document.addEventListener('visibilitychange', resume);
  for (const token of tokens) {
    let failures = 0;
    const resolve = () => {
      if (!active) return;
      if (document.visibilityState === 'hidden') {
        paused.add(resolve);
        return;
      }
      void isSolanaToken2022MintLite(token.mint).then((isToken2022) => {
        if (active) publish({ ...token, isToken2022 });
      }).catch(() => {
        if (!active) return;
        const delay = MINT_PROGRAM_RETRY_MS * (2 ** Math.min(2, failures++));
        const timer = setTimeout(() => { timers.delete(timer); resolve(); }, delay);
        timers.add(timer);
      });
    };
    resolve();
  }
  return () => {
    active = false;
    timers.forEach(clearTimeout);
    document.removeEventListener('visibilitychange', resume);
  };
}
