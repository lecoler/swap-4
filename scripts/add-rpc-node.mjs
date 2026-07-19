import { createInterface, emitKeypressEvents } from 'node:readline';
import { stdin, stdout } from 'node:process';
import {
  addVerifiedNode,
  createEmptyInternalRpcNodeData,
  ensureInternalRpcChain,
  mergeRpcNodeData,
  parseChainId,
  parseConfiguredTransport,
  parseNodeDisabled,
  parseNodeUsage,
  readRpcNodeData,
  verifyNodeCandidate,
  writeRpcNodeData,
} from './lib/rpc-node-config.mjs';

function createPrompt() {
  const readline = createInterface({ input: stdin, output: stdout });
  return {
    ask: (message) => new Promise((resolve) => readline.question(message, resolve)),
    close: () => readline.close(),
  };
}

async function readHidden(message) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    const prompt = createPrompt();
    const value = await prompt.ask(message);
    prompt.close();
    return value;
  }
  stdout.write(message);
  emitKeypressEvents(stdin);
  const previousRaw = stdin.isRaw;
  stdin.setRawMode(true);
  stdin.resume();
  return await new Promise((resolve, reject) => {
    let value = '';
    const cleanup = () => {
      stdin.off('keypress', onKeypress);
      stdin.setRawMode(previousRaw);
      stdin.pause();
    };
    const onKeypress = (character, key) => {
      if (key?.ctrl && key.name === 'c') {
        cleanup();
        reject(new Error('已取消'));
        return;
      }
      if (key?.name === 'return') {
        cleanup();
        stdout.write('\n');
        resolve(value);
        return;
      }
      if (key?.name === 'backspace') {
        if (value.length) {
          value = value.slice(0, -1);
          stdout.write('\b \b');
        }
        return;
      }
      if (character && !key?.ctrl && !key?.meta) {
        value += character;
        stdout.write('*');
      }
    };
    stdin.on('keypress', onKeypress);
  });
}

async function main() {
  const publicData = await readRpcNodeData();
  let prompt = createPrompt();
  stdout.write('请选择节点用途:\n[1] 生产及用户端\n[2] 仅内部开发\n\n');
  const scope = parseNodeUsage(await prompt.ask('请输入选项: '));
  const chainId = parseChainId(await prompt.ask('请输入 Chain ID: '));
  if (!publicData.chains[String(chainId)]) throw new Error(`Chain ${chainId} 尚未配置 probeIntervalMs`);
  const existingInternalData = await readRpcNodeData({ scope: 'internal', optional: true });
  const data = scope === 'public'
    ? publicData
    : ensureInternalRpcChain(existingInternalData ?? createEmptyInternalRpcNodeData(), publicData, chainId);
  stdout.write('\n请选择 Transport:\n[1] HTTP\n[2] WSS\n\n');
  const transport = parseConfiguredTransport(await prompt.ask('请输入选项: '));
  const disabled = parseNodeDisabled(await prompt.ask('是否禁用该节点? (y/N): '));
  prompt.close();
  const url = (await readHidden(`请输入完整 ${transport.toUpperCase()} RPC URL: `)).trim();
  const candidate = { type: transport, chainId, url, disabled };

  stdout.write('\n正在校验节点，请稍候...\n');
  const verified = await verifyNodeCandidate(candidate);
  stdout.write(`用途: ${scope === 'public' ? '生产及用户端' : '仅内部开发'}\n`);
  stdout.write(`Chain ID: ${chainId}\n`);
  if (verified.type === 'http') {
    stdout.write(`类型: 自定义 HTTP\nURL: [hidden]\nHTTP Batch: ${verified.batchSupported ? '支持' : '不支持'}\n`);
  } else {
    stdout.write('类型: 自定义 WSS\nURL: [hidden]\n');
  }
  stdout.write(`状态: ${verified.disabled ? '禁用' : '启用'}\n`);
  stdout.write('Chain 校验: 通过\n');

  prompt = createPrompt();
  const confirm = (await prompt.ask('确认写入配置? (y/n): ')).trim().toLowerCase();
  prompt.close();
  if (confirm !== 'y' && confirm !== 'yes') {
    stdout.write('已取消，配置未修改。\n');
    return;
  }
  addVerifiedNode(data, verified);
  const internalData = scope === 'internal' ? data : existingInternalData ?? createEmptyInternalRpcNodeData();
  mergeRpcNodeData(publicData, internalData);
  await writeRpcNodeData(data, { scope });
  stdout.write(`RPC 节点已写入${scope === 'internal' ? '本地内部配置' : '公共配置'}，revision=${data.revision}。\n`);
}

main().catch((error) => {
  console.error(`RPC 节点添加失败: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
