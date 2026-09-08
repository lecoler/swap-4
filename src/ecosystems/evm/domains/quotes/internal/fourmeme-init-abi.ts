export const fourMemeInitAbi = [
  {
    inputs: [{ name: '', type: 'address' }],
    name: '_tokenInfos',
    outputs: [
      { name: 'base', type: 'address' },
      { name: 'quote', type: 'address' },
      { name: 'template', type: 'uint256' },
      { name: 'totalSupply', type: 'uint256' },
      { name: 'maxOffers', type: 'uint256' },
      { name: 'maxRaising', type: 'uint256' },
      { name: 'launchTime', type: 'uint256' },
      { name: 'offers', type: 'uint256' },
      { name: 'funds', type: 'uint256' },
      { name: 'lastPrice', type: 'uint256' },
      { name: 'K', type: 'uint256' },
      { name: 'T', type: 'uint256' },
      { name: 'status', type: 'uint256' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
