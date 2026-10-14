import { createPublicClient, getContractAddress, http, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export const ROUTER_CHAINS = [
  { name: 'Ethereum', id: 1, urls: ['https://ethereum-rpc.publicnode.com', 'https://eth.merkle.io'] },
  { name: 'BSC', id: 56, urls: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org'] },
  { name: 'Base', id: 8453, urls: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'] },
  { name: 'Arbitrum', id: 42161, urls: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'] },
  { name: 'PGP', id: 860621, urls: ['https://api.elastos.io/pg', 'https://pgpnode.pgachain.org'] },
  { name: 'X Layer', id: 196, urls: ['https://xlayerrpc.okx.com', 'https://rpc.xlayer.tech'] },
  { name: 'Robinhood', id: 4663, urls: ['https://robinhood-rpc.publicnode.com'] },
];

export function deploymentAccount(name) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(process.env[name] ?? '')) throw Error(`${name} is missing or invalid`);
  try { return privateKeyToAccount(process.env[name]); } catch { throw Error(`${name} is invalid`); }
}

// A completed chain is excluded only after its recorded creation transaction is verified.
export function nonceReport(states, frozenNonce) {
  const pending = states.filter((s) => !s.completed);
  const target = Math.max(frozenNonce, ...pending.map((s) => s.latest ?? frozenNonce));
  return states.map((s) => ({ ...s, targetNonce: frozenNonce,
    fillTarget: target,
    fillTransactions: s.completed ? 0 : s.latest === s.pending && s.latest <= frozenNonce ? target - s.latest : null,
    blocked: !!s.error || (!s.completed && (s.latest !== frozenNonce || s.pending !== frozenNonce || !s.vacant)),
    reason: s.error || (s.completed ? undefined : s.latest > frozenNonce ? '冻结 nonce 已被使用，停止并重新规划统一地址'
      : s.latest !== s.pending ? '存在待处理交易，先确认结果'
        : !s.vacant ? '目标地址已占用' : s.latest !== frozenNonce ? 'nonce 不一致，先由用户补齐' : undefined),
  }));
}

export async function auditRouterNonces(plan, completed = {}) {
  const expected = getContractAddress({ from: plan.deployer, nonce: BigInt(plan.nonce) });
  if (expected !== plan.address) throw Error('Frozen router address does not match CREATE');
  const states = await Promise.all(ROUTER_CHAINS.map(async (chain) => {
    let failure;
    for (const url of chain.urls) {
      const client = createPublicClient({ transport: http(url, { timeout: 15000, retryCount: 0 }) });
      try {
        if (await client.getChainId() !== chain.id) throw Error('RPC chain mismatch');
        const [latest, pending, code, accountNonce] = await Promise.all([
          client.getTransactionCount({ address: plan.deployer, blockTag: 'latest' }),
          client.getTransactionCount({ address: plan.deployer, blockTag: 'pending' }),
          client.getCode({ address: plan.address }),
          client.getTransactionCount({ address: plan.address }),
        ]);
        const record = completed[chain.id];
        if (record) {
          const [receipt, tx] = await Promise.all([
            client.getTransactionReceipt({ hash: record.transactionHash }), client.getTransaction({ hash: record.transactionHash }),
          ]);
          if (receipt.status !== 'success' || receipt.contractAddress?.toLowerCase() !== plan.address.toLowerCase()
            || tx.from.toLowerCase() !== plan.deployer.toLowerCase() || tx.to !== null || tx.nonce !== plan.nonce
            || !code || keccak256(code) !== record.runtimeHash) throw Error('Recorded router deployment mismatch');
        }
        return { chain: chain.name, chainId: chain.id, latest, pending, vacant: (!code || code === '0x') && accountNonce === 0, completed: !!record };
      } catch { failure = 'RPC 或已记录部署验证失败；不得广播或自动补 nonce'; }
    }
    return { chain: chain.name, chainId: chain.id, error: failure };
  }));
  return nonceReport(states, plan.nonce);
}
