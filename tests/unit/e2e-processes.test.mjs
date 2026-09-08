// @vitest-environment node
import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { runManagedE2e } from '../../scripts/lib/e2e-processes.mjs';

async function listen() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}

async function close(server) {
  await new Promise((resolve) => server.close(resolve));
}

async function freePort() {
  const server = await listen();
  const port = server.address().port;
  await close(server);
  return port;
}

async function assertPortReleased(port) {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  await close(server);
}

function commands(port, testSource = 'process.exit(0)') {
  return {
    port,
    previewCommand: [process.execPath, '-e', `require('node:http').createServer((req,res)=>res.end('ready')).listen(${port},'127.0.0.1')`],
    testCommand: [process.execPath, '-e', testSource],
    stdio: 'ignore',
    startupTimeoutMs: 5_000,
    shutdownTimeoutMs: 200,
  };
}

describe('managed E2E process lifecycle', () => {
  it.each([0, 17])('preserves test exit code %s and releases its own preview port', async (exitCode) => {
    const port = await freePort();
    expect(await runManagedE2e(commands(port, `process.exit(${exitCode})`))).toBe(exitCode);
    await assertPortReleased(port);
  });

  it('fails safely on an occupied port and leaves the existing service alive', async () => {
    const server = await listen();
    try {
      await expect(runManagedE2e(commands(server.address().port))).rejects.toThrow('已占用');
      expect(server.listening).toBe(true);
    } finally {
      await close(server);
    }
  });

  it('reports preview startup failure without leaving a process or port behind', async () => {
    const port = await freePort();
    await expect(runManagedE2e({
      ...commands(port),
      previewCommand: [process.execPath, '-e', 'process.exit(9)'],
    })).rejects.toThrow('预览服务启动失败');
    await assertPortReleased(port);
  });

  it('bounds a hanging test run and closes its own preview', async () => {
    const port = await freePort();
    await expect(runManagedE2e({
      ...commands(port, 'setInterval(()=>{},1000)'),
      runTimeoutMs: 250,
    })).rejects.toThrow('执行超时');
    await assertPortReleased(port);
  });

  it('cancels only its managed processes and exits without hanging', async () => {
    const port = await freePort();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300);
    try {
      expect(await runManagedE2e({
        ...commands(port, 'setInterval(()=>{},1000)'),
        signal: controller.signal,
      })).toBe(130);
    } finally {
      clearTimeout(timeout);
    }
    await assertPortReleased(port);
  });
});
