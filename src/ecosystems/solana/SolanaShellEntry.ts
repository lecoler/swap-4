import { Buffer } from 'buffer';

type SolanaShellComponent = typeof import('./SolanaShell').SolanaShell;

type GlobalWithBuffer = typeof globalThis & {
  Buffer?: typeof Buffer;
};

const globalWithBuffer = globalThis as GlobalWithBuffer;

globalWithBuffer.Buffer ??= Buffer;

export async function loadSolanaShellComponent(): Promise<SolanaShellComponent> {
  const module = await import('./SolanaShell');
  return module.SolanaShell;
}
