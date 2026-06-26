// 内盘类型识别已经下沉到 Handler，本文件只保留各内盘合约地址配置。
export const INTERNAL_POOL_CONTRACTS = {
  fourmeme: {
    56: {
      owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
      contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
      helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
    },
  },
  flap: {
    56: {
      owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
      contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
    },
  },
  openfour: {
    56: {
      contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
      helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
    },
  },
} as const;
