export const cheesePoolComponents = [
  { name: 'index', type: 'uint256' },
  { name: 'owner', type: 'address' },
  { name: 'token', type: 'address' },
  { name: 'quoteToken', type: 'address' },
  { name: 'fundManager', type: 'address' },
  { name: 'router', type: 'address' },
  { name: 'initialBase', type: 'uint256' },
  { name: 'initialQuote', type: 'uint256' },
  { name: 'totalSellingBase', type: 'uint256' },
  { name: 'reserveBase', type: 'uint256' },
  { name: 'reserveQuote', type: 'uint256' },
  { name: 'state', type: 'uint8' },
  { name: 'listedAt', type: 'uint256' },
  { name: 'tokenType', type: 'uint8' },
  { name: 'vault', type: 'address' },
  { name: 'vaultFactory', type: 'address' },
  { name: 'poolDetails', type: 'string' },
] as const;

export const cheeseInitAbi = [
  {
    inputs: [{ name: 'token', type: 'address' }],
    name: 'getBondingCurvePoolByToken',
    outputs: [{
      components: cheesePoolComponents,
      name: 'pool',
      type: 'tuple',
    }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'fundManager', type: 'address' }],
    name: 'bondingCurveProgressBps',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'fundManager', type: 'address' }],
    name: 'bondingCurveGraduationQuote',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
