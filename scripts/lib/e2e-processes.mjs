import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { createServer } from 'node:net';

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function startProcess(command, cwd, stdio) {
  const child = spawn(command[0], command.slice(1), { cwd, stdio, shell: false, windowsHide: true });
  const task = { child, result: undefined, done: undefined };
  task.done = new Promise((resolve) => {
    const finish = (result) => {
      if (task.result) return;
      task.result = result;
      resolve(result);
    };
    child.once('error', (error) => finish({ code: 1, error }));
    child.once('exit', (code, signal) => finish({ code: code ?? 1, signal }));
  });
  return task;
}

async function finishesWithin(task, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      task.done.then(() => true),
      new Promise((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function stopProcess(task, timeoutMs) {
  if (!task || task.result) return;
  task.child.kill('SIGTERM');
  if (await finishesWithin(task, timeoutMs)) return;
  task.child.kill('SIGKILL');
  if (!await finishesWithin(task, timeoutMs)) throw new Error('E2E 自建进程未能在关闭时限内退出。');
}

async function assertPortAvailable(port) {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', () => reject(new Error(`E2E 端口 ${port} 已占用；不会复用或关闭现有服务。`)));
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}

function probeServer(port) {
  return new Promise((resolve) => {
    const request = get({ host: '127.0.0.1', port, path: '/', timeout: 500 }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.once('timeout', () => request.destroy());
    request.once('error', () => resolve(false));
  });
}

async function waitUntilReady(task, port, timeoutMs, signal) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error('E2E 已取消。');
    if (task.result) throw new Error(`E2E 预览服务启动失败（退出码 ${task.result.code}）。`);
    if (await probeServer(port)) {
      if (task.result) throw new Error('E2E 预览服务在就绪期间退出。');
      return;
    }
    await delay(50);
  }
  throw new Error('E2E 预览服务启动超时。');
}

export async function runManagedE2e({
  cwd = process.cwd(),
  buildCommand,
  previewCommand,
  testCommand,
  port = 4173,
  signal,
  startupTimeoutMs = 30_000,
  shutdownTimeoutMs = 2_000,
  runTimeoutMs = 20 * 60_000,
  stdio = 'inherit',
}) {
  const ownedTasks = [];
  const abort = () => {
    for (const task of ownedTasks) {
      if (!task.result) task.child.kill('SIGTERM');
    }
  };
  const start = (command) => {
    if (signal?.aborted) throw new Error('E2E 已取消。');
    const task = startProcess(command, cwd, stdio);
    ownedTasks.push(task);
    return task;
  };
  const complete = async (task) => {
    if (!await finishesWithin(task, runTimeoutMs)) throw new Error('E2E 执行超时。');
    if (task.result.error) throw new Error(`E2E 进程无法启动：${task.result.error.code ?? 'unknown'}`);
    return task.result.code;
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    await assertPortAvailable(port);
    if (buildCommand) {
      const buildCode = await complete(start(buildCommand));
      if (buildCode !== 0) return signal?.aborted ? 130 : buildCode;
    }
    const preview = start(previewCommand);
    await waitUntilReady(preview, port, startupTimeoutMs, signal);
    const exitCode = await complete(start(testCommand));
    return signal?.aborted ? 130 : exitCode;
  } catch (error) {
    if (signal?.aborted) return 130;
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    for (const task of ownedTasks.reverse()) await stopProcess(task, shutdownTimeoutMs);
  }
}
