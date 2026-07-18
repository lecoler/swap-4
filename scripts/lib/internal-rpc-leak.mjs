import { getNodeRealUrl } from './rpc-node-config.mjs';

export function buildInternalRpcLeakNeedles(data) {
  const needles = [];
  for (const [chainKey, chain] of Object.entries(data.chains)) {
    const chainId = Number(chainKey);
    for (const node of chain.httpNodes) {
      needles.push({ nodeId: node.id, value: node.url });
    }
    for (const node of chain.wssNodes ?? []) {
      needles.push({ nodeId: node.id, value: node.url });
    }
    for (const node of chain.nodeReal) {
      needles.push({ nodeId: node.id, value: node.key });
      for (const transport of node.transports) {
        needles.push({ nodeId: node.id, value: getNodeRealUrl(chainId, node.key, transport) });
      }
    }
  }
  return needles.filter((needle) => typeof needle.value === 'string' && needle.value.length > 0);
}

export function findInternalRpcLeaks(artifacts, data) {
  const needles = buildInternalRpcLeakNeedles(data);
  const hits = [];
  for (const artifact of artifacts) {
    for (const needle of needles) {
      if (artifact.content.includes(needle.value)) {
        hits.push({ file: artifact.file, nodeId: needle.nodeId });
      }
    }
  }
  return hits.filter((hit, index) => (
    hits.findIndex((candidate) => candidate.file === hit.file && candidate.nodeId === hit.nodeId) === index
  ));
}
