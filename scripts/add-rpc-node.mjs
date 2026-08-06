import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import {
  addVerifiedNode,
  createEmptyInternalRpcNodeData,
  ensureInternalRpcChain,
  mergeRpcNodeData,
  parseChainId,
  parseConfiguredTransport,
  parseDefaultYesConfirmation,
  parseNodeUsage,
  parseProbeIntervalMs,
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

function readArgument(args, name) {
  const inlinePrefix = `${name}=`;
  const inline = args.find((argument) => argument.startsWith(inlinePrefix));
  if (inline) return inline.slice(inlinePrefix.length);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function hasArgument(args, name) {
  return args.some((argument) => argument === name || argument.startsWith(`${name}=`));
}

async function main() {
  const publicData = await readRpcNodeData();
  const args = process.argv.slice(2);
  const nonInteractive = args.length > 0;
  const prompt = nonInteractive ? undefined : createPrompt();
  try {
    if (prompt) stdout.write('请选择节点用途:\n[1] 生产及用户端\n[2] 仅内部开发\n\n');
    const scope = parseNodeUsage(
      nonInteractive ? readArgument(args, '--scope') ?? '' : await prompt.ask('请输入选项: '),
    );
    const chainId = parseChainId(
      nonInteractive ? readArgument(args, '--chain-id') ?? '' : await prompt.ask('请输入 Chain ID: '),
    );
    const chainExists = publicData.chains[String(chainId)] !== undefined;
    const hasProbeIntervalArgument = hasArgument(args, '--probe-interval-ms');
    let probeIntervalMs;
    if (scope === 'internal') {
      if (hasProbeIntervalArgument) {
        throw new Error('--probe-interval-ms 仅用于首次创建公共链配置');
      }
      if (!chainExists) throw new Error(`Chain ${chainId} 尚未配置公共 probeIntervalMs`);
    } else if (chainExists) {
      if (hasProbeIntervalArgument) {
        throw new Error(`Chain ${chainId} 已存在，--probe-interval-ms 仅用于首次创建公共链配置`);
      }
    } else {
      probeIntervalMs = parseProbeIntervalMs(
        nonInteractive
          ? readArgument(args, '--probe-interval-ms') ?? ''
          : await prompt.ask('该公共链尚未配置，请输入 probeIntervalMs（正整数毫秒）: '),
      );
    }

    const existingInternalData = await readRpcNodeData({ scope: 'internal', optional: true });
    const data = scope === 'public'
      ? publicData
      : ensureInternalRpcChain(existingInternalData ?? createEmptyInternalRpcNodeData(), publicData, chainId);
    if (prompt) stdout.write('\n请选择 Transport:\n[1] HTTP\n[2] WSS\n\n');
    const transport = parseConfiguredTransport(
      nonInteractive ? readArgument(args, '--transport') ?? '' : await prompt.ask('请输入选项: '),
    );
    const url = (
      nonInteractive ? readArgument(args, '--url') ?? '' : await prompt.ask(`请输入完整 ${transport.toUpperCase()} RPC URL: `)
    ).trim();
    const verificationOrigin = transport === 'http'
      ? (
          nonInteractive
            ? readArgument(args, '--origin') ?? ''
            : await prompt.ask('可选验证 Origin（仅用于本次校验，不写入配置；留空跳过）: ')
        ).trim()
      : '';
    const candidate = {
      type: transport,
      chainId,
      url,
      disabled: false,
      ...(verificationOrigin ? { verificationOrigin } : {}),
    };

    stdout.write('\n正在校验节点，请稍候...\n');
    const verified = await verifyNodeCandidate(candidate);
    stdout.write(`用途: ${scope === 'public' ? '生产及用户端' : '仅内部开发'}\n`);
    stdout.write(`Chain ID: ${chainId}\n`);
    if (probeIntervalMs !== undefined) stdout.write(`新链 probeIntervalMs: ${probeIntervalMs}\n`);
    if (verified.type === 'http') {
      stdout.write(`类型: 自定义 HTTP\nURL: [hidden]\nHTTP Batch: ${verified.batchSupported ? '支持' : '不支持'}\n`);
    } else {
      stdout.write('类型: 自定义 WSS\nURL: [hidden]\n');
    }
    stdout.write(`状态: ${verified.disabled ? '禁用' : '启用'}\n`);
    stdout.write('Chain 校验: 通过\n');

    const confirmed = nonInteractive
      ? args.includes('--yes')
      : parseDefaultYesConfirmation(await prompt.ask('确认写入配置? (Y/n): '));
    if (!confirmed) {
      stdout.write(nonInteractive ? '缺少 --yes，配置未修改。\n' : '已取消，配置未修改。\n');
      return;
    }
    addVerifiedNode(data, verified, { probeIntervalMs });
    const internalData = scope === 'internal' ? data : existingInternalData ?? createEmptyInternalRpcNodeData();
    mergeRpcNodeData(publicData, internalData);
    await writeRpcNodeData(data, { scope });
    stdout.write(`RPC 节点已写入${scope === 'internal' ? '本地内部配置' : '公共配置'}，revision=${data.revision}。\n`);
  } finally {
    prompt?.close();
  }
}

main().catch((error) => {
  console.error(`RPC 节点添加失败: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
