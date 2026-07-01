export const handlerDetectAbi = [
  {
    inputs: [{ internalType: 'address[]', name: 'tokens', type: 'address[]' }],
    name: 'detectTokenPoolTypes',
    outputs: [{ internalType: 'int256[]', name: 'poolTypes', type: 'int256[]' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
