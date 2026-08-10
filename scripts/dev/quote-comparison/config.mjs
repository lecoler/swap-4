import { keccak256, toBytes } from 'viem';

export const CHAIN_ID = 56;
export const CHAIN_NAME = 'BNB Smart Chain';
export const DEFAULT_RPC_URL = 'https://bsc-dataseed.binance.org';
export const DEFAULT_SLIPPAGE_BPS = 100;

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

// User-provided BSC deployment; checksum, runtime bytecode, and read-only quotes verified.
// https://bscscan.com/address/0x3FE06729DCD5C5511816CeA7D70D9b1158197280
export const ROUTEFI_QUOTE_ENGINE = '0x3FE06729DCD5C5511816CeA7D70D9b1158197280';

// User-provided BSC token contracts. The runner preserves these exact strings,
// derives EIP-55 checksums, and requires non-empty runtime code before quoting.
export const USER_PROVIDED_TARGET_TOKEN_ADDRESSES = [
  '0xc81ff7db065115652e97270adefd916087d33333',
  '0x6da16fed94535f71434110d56de36cf3b3263528',
  '0x43dcb8282b7d31e0a49ed737389a9c59ad02d41a',
  '0x68190910c37184cd24cf49a9339cd376d10aa14f',
  '0x698488b388b4151b3ae800f786896125a1dede7b',
  '0x338c51b6a31a4a62b9148e31b02ee220981b8888',
  '0x83165815d48b8646371e5ec1f40bcb4ca3888888',
  '0x8d4a7d874cf7d1ec3f209364b7ed073fe889c931',
];

// Mirrors src/ecosystems/evm/domains/tokens/common-tokens.ts. The runner checks
// that every non-native address still exists in that project source before use.
export const COMMON_TOKENS = [
  {
    symbol: 'BNB',
    name: 'BNB',
    address: ZERO_ADDRESS,
    decimals: 18,
    exactInputAmount: '0.001',
  },
  {
    symbol: 'WBNB',
    name: 'Wrapped BNB',
    address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    decimals: 18,
    exactInputAmount: '0.001',
    sourceUrl: 'https://bscscan.com/token/0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  },
  {
    symbol: 'ETH',
    name: 'Binance-Peg Ethereum Token',
    address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
    decimals: 18,
    exactInputAmount: '0.001',
    sourceUrl: 'https://bscscan.com/token/0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
  },
  {
    symbol: 'USDT',
    name: 'Tether USD',
    address: '0x55d398326f99059fF775485246999027B3197955',
    decimals: 18,
    exactInputAmount: '1',
    sourceUrl: 'https://bscscan.com/token/0x55d398326f99059fF775485246999027B3197955',
  },
  {
    symbol: 'USDC',
    name: 'USD Coin',
    address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    decimals: 18,
    exactInputAmount: '1',
    sourceUrl: 'https://bscscan.com/token/0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
  },
  {
    symbol: 'USD1',
    name: 'World Liberty Financial USD',
    address: '0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d',
    decimals: 18,
    exactInputAmount: '1',
    sourceUrl: 'https://bscscan.com/token/0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d',
  },
  {
    symbol: 'FIST',
    name: 'FistToken',
    address: '0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A',
    decimals: 6,
    exactInputAmount: '1',
    sourceUrl: 'https://bscscan.com/token/0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A',
  },
];

export const CONTROL_CHROME_SOURCES = ['routefi', 'pancakeswap', 'uniswap', 'lvswap'];
export const ALL_SOURCES = CONTROL_CHROME_SOURCES;

export const SOURCE_LABELS = {
  routefi: 'RouteFi',
  pancakeswap: 'PancakeSwap',
  uniswap: 'Uniswap',
  lvswap: 'LVSwap',
};

const routeFiVenueKey = (name) => keccak256(toBytes(name)).toLowerCase();

export const ROUTEFI_VENUE_LABELS = new Map([
  [routeFiVenueKey('PANCAKE_V2'), 'PancakeSwap V2'],
  [routeFiVenueKey('PANCAKE_V3'), 'PancakeSwap V3'],
  [routeFiVenueKey('PANCAKE_INFINITY'), 'PancakeSwap Infinity CL'],
  [routeFiVenueKey('UNISWAP_V2'), 'Uniswap V2'],
  [routeFiVenueKey('UNISWAP_V3'), 'Uniswap V3'],
  [routeFiVenueKey('UNISWAP_V4'), 'Uniswap V4'],
  [routeFiVenueKey('FST_SWAP'), 'FSTSwap'],
  [routeFiVenueKey('CUSTOM_ROUTER'), 'Custom Router'],
  [routeFiVenueKey('NATIVE_BRIDGE'), 'Native Bridge'],
]);

export const ROUTEFI_PROTOCOL_LABELS = new Map([
  [0, 'V2-like'],
  [1, 'V3-like'],
  [2, 'PancakeSwap Infinity CL'],
  [3, 'Custom Router'],
  [4, 'Uniswap V4'],
  [5, 'Native Bridge'],
]);
