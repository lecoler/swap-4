type BufferConstructor = typeof import('buffer').Buffer;

type GlobalWithBuffer = typeof globalThis & {
  Buffer?: BufferConstructor;
};

let bufferModulePromise: Promise<typeof import('buffer')> | undefined;

export async function ensureSolanaSdkRuntime(): Promise<void> {
  const globalWithBuffer = globalThis as GlobalWithBuffer;
  if (globalWithBuffer.Buffer) return;

  bufferModulePromise ??= import('buffer').catch((error) => {
    bufferModulePromise = undefined;
    throw error;
  });
  const { Buffer } = await bufferModulePromise;
  globalWithBuffer.Buffer ??= Buffer;
}

export async function loadSolanaSdkModule<T>(loader: () => Promise<T>): Promise<T> {
  await ensureSolanaSdkRuntime();
  return loader();
}
