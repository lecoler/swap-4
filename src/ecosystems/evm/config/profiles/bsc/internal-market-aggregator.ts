import type { EvmInternalMarketAggregatorProfile } from '../../chain-registration';

// 用户提供的 BSC 内盘聚合询价与交易入口；2026-08-15 已完成 25 组双 RPC 买卖只读矩阵。
export const BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE = {
  chainId: 56,
  enabled: true,
  abiVersion: 'bsc-internal-market-v1',
  configVersion: 'bsc-internal-market-v1-2026-08-15.1',
  contracts: {
    quoteEngine: '0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2',
    swapExecutor: '0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F',
    approvalSpender: '0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F',
    // 不是用户提供地址；该 Route 依赖已由五样本、双 RPC 固定路线只读验证。
    internalMarketAdapter: '0x720C2f2bB38844081B08DCFBCE70DBB3DC777323',
  },
  protocolType: 7,
  venues: {
    fourmeme: {
      venueKey: '0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8',
      adapterDataMode: 'empty',
      // Four.meme V2 卖出由官方 TokenManager2 从用户账户拉取主代币。
      sellApprovalSpender: '0x5c952063c7fc8610FFDB798152D69F0B9550762b',
    },
    openfour: {
      venueKey: '0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b',
      adapterDataMode: 'openfour-options-proof',
    },
    flap: {
      venueKey: '0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a',
      adapterDataMode: 'empty',
    },
    cheese: {
      venueKey: '0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77',
      adapterDataMode: 'empty',
    },
  },
} as const satisfies EvmInternalMarketAggregatorProfile<56>;
