import {
  getNodeRealUrl,
  probeHttpNode,
  probeWssNode,
  readRpcNodeData,
  redactKey,
  writeRpcNodeData,
} from './lib/rpc-node-config.mjs';

const writeChanges = process.argv.includes('--write');
const data = await readRpcNodeData();
let changed = false;
let failed = false;

for (const [chainKey, chain] of Object.entries(data.chains)) {
  const chainId = Number(chainKey);
  for (const node of chain.httpNodes) {
    try {
      const result = await probeHttpNode(node.url, chainId);
      console.log(`[ok] Chain ${chainId} HTTP ${node.id}: batch=${result.batchSupported}`);
      if (node.batchSupported !== result.batchSupported) {
        changed = true;
        if (writeChanges) node.batchSupported = result.batchSupported;
      }
    } catch (error) {
      failed = true;
      console.error(`[failed] Chain ${chainId} HTTP ${node.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const node of chain.nodeReal) {
    for (const transport of node.transports) {
      try {
        const url = getNodeRealUrl(chainId, node.key, transport);
        if (transport === 'http') {
          const result = await probeHttpNode(url, chainId);
          console.log(`[ok] Chain ${chainId} NodeReal ${redactKey(node.key)} HTTP: batch=${result.batchSupported}`);
          if (node.httpBatchSupported !== result.batchSupported) {
            changed = true;
            if (writeChanges) node.httpBatchSupported = result.batchSupported;
          }
        } else {
          await probeWssNode(url, chainId);
          console.log(`[ok] Chain ${chainId} NodeReal ${redactKey(node.key)} WSS`);
        }
      } catch (error) {
        failed = true;
        console.error(`[failed] Chain ${chainId} NodeReal ${redactKey(node.key)} ${transport.toUpperCase()}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

if (writeChanges && changed) {
  data.revision += 1;
  await writeRpcNodeData(data);
  console.log(`RPC capability changes saved. revision=${data.revision}`);
} else if (changed) {
  console.log('RPC capability differences found. Run pnpm rpc:verify --write to save them.');
}

if (failed) process.exitCode = 1;
