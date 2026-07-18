import {
  getNodeRealUrl,
  mergeRpcNodeData,
  probeHttpNode,
  probeWssNode,
  readRpcNodeData,
  redactKey,
  writeRpcNodeData,
} from './lib/rpc-node-config.mjs';

const writeChanges = process.argv.includes('--write');
const includeInternal = process.argv.includes('--include-internal');
const publicData = await readRpcNodeData();
const configs = [{ scope: 'public', label: 'public', data: publicData }];
if (includeInternal) {
  const internalData = await readRpcNodeData({ scope: 'internal', optional: true });
  if (internalData) {
    mergeRpcNodeData(publicData, internalData);
    configs.push({ scope: 'internal', label: 'internal', data: internalData });
  } else {
    console.log('[skip] Internal RPC config does not exist.');
  }
}
let failed = false;

for (const config of configs) {
  let changed = false;
  for (const [chainKey, chain] of Object.entries(config.data.chains)) {
    const chainId = Number(chainKey);
    for (const node of chain.httpNodes) {
      try {
        const result = await probeHttpNode(node.url, chainId);
        console.log(`[ok] [${config.label}] Chain ${chainId} HTTP ${node.id}: batch=${result.batchSupported}`);
        if (node.batchSupported !== result.batchSupported) {
          changed = true;
          if (writeChanges) node.batchSupported = result.batchSupported;
        }
      } catch (error) {
        failed = true;
        console.error(`[failed] [${config.label}] Chain ${chainId} HTTP ${node.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const node of chain.wssNodes ?? []) {
      try {
        await probeWssNode(node.url, chainId);
        console.log(`[ok] [${config.label}] Chain ${chainId} WSS ${node.id}`);
      } catch (error) {
        failed = true;
        console.error(`[failed] [${config.label}] Chain ${chainId} WSS ${node.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const node of chain.nodeReal) {
      const nodeReference = config.scope === 'internal' ? node.id : redactKey(node.key);
      for (const transport of node.transports) {
        try {
          const url = getNodeRealUrl(chainId, node.key, transport);
          if (transport === 'http') {
            const result = await probeHttpNode(url, chainId);
            console.log(`[ok] [${config.label}] Chain ${chainId} NodeReal ${nodeReference} HTTP: batch=${result.batchSupported}`);
            if (node.httpBatchSupported !== result.batchSupported) {
              changed = true;
              if (writeChanges) node.httpBatchSupported = result.batchSupported;
            }
          } else {
            await probeWssNode(url, chainId);
            console.log(`[ok] [${config.label}] Chain ${chainId} NodeReal ${nodeReference} WSS`);
          }
        } catch (error) {
          failed = true;
          console.error(`[failed] [${config.label}] Chain ${chainId} NodeReal ${nodeReference} ${transport.toUpperCase()}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }

  if (writeChanges && changed) {
    config.data.revision += 1;
    await writeRpcNodeData(config.data, { scope: config.scope });
    console.log(`[${config.label}] RPC capability changes saved. revision=${config.data.revision}`);
  } else if (changed) {
    const includeFlag = config.scope === 'internal' ? ' --include-internal' : '';
    console.log(`[${config.label}] RPC capability differences found. Run pnpm rpc:verify${includeFlag} --write to save them.`);
  }
}

if (failed) process.exitCode = 1;
