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
  cheese: {
    56: {
      // CheesePad BSC PoolManager，已通过官方前端产物、主网 runtime 和关键 selector 只读核验。
      contract: '0xD9CcE715619fA9082d21375B6B37A3a0d99138F4',
    },
  },
} as const;
