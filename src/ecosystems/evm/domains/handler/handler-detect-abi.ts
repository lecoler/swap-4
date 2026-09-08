export const handlerDetectAbi = [
  {
    inputs: [{ name: 'tokens', type: 'address[]' }],
    name: 'detectTokenPoolTypes',
    outputs: [{ name: 'poolTypes', type: 'int256[]' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
