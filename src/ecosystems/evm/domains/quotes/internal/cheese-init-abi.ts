export const cheesePoolComponents = [
  { internalType: 'uint256', name: 'index', type: 'uint256' },
  { internalType: 'address', name: 'owner', type: 'address' },
  { internalType: 'address', name: 'token', type: 'address' },
  { internalType: 'address', name: 'quoteToken', type: 'address' },
  { internalType: 'address', name: 'fundManager', type: 'address' },
  { internalType: 'address', name: 'router', type: 'address' },
  { internalType: 'uint256', name: 'initialBase', type: 'uint256' },
  { internalType: 'uint256', name: 'initialQuote', type: 'uint256' },
  { internalType: 'uint256', name: 'totalSellingBase', type: 'uint256' },
  { internalType: 'uint256', name: 'reserveBase', type: 'uint256' },
  { internalType: 'uint256', name: 'reserveQuote', type: 'uint256' },
  { internalType: 'uint8', name: 'state', type: 'uint8' },
  { internalType: 'uint256', name: 'listedAt', type: 'uint256' },
  { internalType: 'uint8', name: 'tokenType', type: 'uint8' },
  { internalType: 'address', name: 'vault', type: 'address' },
  { internalType: 'address', name: 'vaultFactory', type: 'address' },
  { internalType: 'string', name: 'poolDetails', type: 'string' },
] as const;

export const cheeseInitAbi = [
  {
    inputs: [{ internalType: 'address', name: 'token', type: 'address' }],
    name: 'getBondingCurvePoolByToken',
    outputs: [{
      components: cheesePoolComponents,
      internalType: 'struct PoolManagerStorage.BondingCurvePool',
      name: 'pool',
      type: 'tuple',
    }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'fundManager', type: 'address' }],
    name: 'bondingCurveProgressBps',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'fundManager', type: 'address' }],
    name: 'bondingCurveGraduationQuote',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
