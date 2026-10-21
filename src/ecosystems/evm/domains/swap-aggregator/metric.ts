import { parseAbi, parseAbiParameters } from 'viem';
// Metric uses the existing custom-segment protocol (3), not Uni V3. This keeps
// deployed executor/quoter ABIs unchanged; it does not classify tokens as launches.
export const METRIC_FACTORY = '0x2a53833cc95548cf52c7b159110e22d3a9018f32';
export const METRIC_CHAINS:Readonly<Partial<Record<number, string>>> = { 1: 'ethereum', 56: 'bsc', 4663: 'robinhood' };
export const METRIC_HOP = parseAbiParameters('(address pool,bytes extensionData)');
export const METRIC_READER_ABI = parseAbi([
 'function readPools(address[] pools) view returns ((bool valid,address token0,address token1,uint256 balance0,uint256 balance1)[])',
]);
