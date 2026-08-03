export const INTERNAL_POOL_CONTRACTS = {
  fourmeme: {
    56: {
      owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
      contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
      helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
      // Upgradeable Swap Router observed in the successful BSC stock-raised-token buy below.
      // https://bscscan.com/tx/0xa8c0e6c22d62ea5e815e3fc65013c41336637f7694193e62598d3139963b80de
      stockRouter: '0x1de460f363AF910f51726DEf188F9004276Bf4bc',
      // Official PancakeSwap V3 BSC deployment manifest:
      // https://github.com/pancakeswap/pancake-v3-contracts/blob/main/deployments/bscMainnet.json
      stockV3Factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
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
