const QUOTE_PARAMS_COMPONENTS = [
  { internalType: 'address', name: 'tokenIn', type: 'address' },
  { internalType: 'address', name: 'tokenOut', type: 'address' },
  { internalType: 'uint256', name: 'amountIn', type: 'uint256' },
  { internalType: 'uint256', name: 'amountOut', type: 'uint256' },
  { internalType: 'uint8', name: 'feeMode', type: 'uint8' },
] as const;

export const handlerTaxAbi = [
  {
    inputs: [
      {
        components: [
          {
            components: QUOTE_PARAMS_COMPONENTS,
            internalType: 'struct Handler.QuoteParams',
            name: 'buyParams',
            type: 'tuple',
          },
          {
            components: QUOTE_PARAMS_COMPONENTS,
            internalType: 'struct Handler.QuoteParams',
            name: 'sellParams',
            type: 'tuple',
          },
          { internalType: 'uint256', name: 'buyExpectedOut', type: 'uint256' },
          { internalType: 'uint256', name: 'buyMinOut', type: 'uint256' },
          { internalType: 'uint256', name: 'sellExpectedOut', type: 'uint256' },
          { internalType: 'uint256', name: 'sellMinOut', type: 'uint256' },
          { internalType: 'uint256', name: 'transferBps', type: 'uint256' },
          { internalType: 'address', name: 'transferProbe', type: 'address' },
          { internalType: 'uint8', name: 'flags', type: 'uint8' },
          { internalType: 'uint256', name: 'deadline', type: 'uint256' },
        ],
        internalType: 'struct Handler.TaxSimulationRequest',
        name: 'request',
        type: 'tuple',
      },
    ],
    name: 'simulateTokenTaxes',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'uint8', name: 'statusBits', type: 'uint8' },
      { internalType: 'uint8', name: 'failedStage', type: 'uint8' },
      { internalType: 'uint256', name: 'expectedBuyOut', type: 'uint256' },
      { internalType: 'uint256', name: 'actualBuyOut', type: 'uint256' },
      { internalType: 'uint256', name: 'expectedSellOut', type: 'uint256' },
      { internalType: 'uint256', name: 'actualSellOut', type: 'uint256' },
      { internalType: 'uint256', name: 'transferSent', type: 'uint256' },
      { internalType: 'uint256', name: 'transferReceived', type: 'uint256' },
    ],
    name: 'TaxSimulationResult',
    type: 'error',
  },
] as const;
