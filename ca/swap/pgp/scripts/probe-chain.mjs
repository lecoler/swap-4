import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createPublicClient, http, encodeFunctionData, parseAbi, formatEther } from 'viem';
import { RPC, CHAIN } from './deployment.mjs';
const client = createPublicClient({ transport: http(RPC, { timeout: 15000, retryCount: 0 }) });
const abi = parseAbi(['function getPair(address,address) view returns(address)', 'function token0() view returns(address)',
  'function token1() view returns(address)', 'function getReserves() view returns(uint112,uint112,uint32)',
  'function getAmountsOut(uint256,address[]) view returns(uint256[])']);
const target = '0x1000000000000000000000000000000000000001';
const report = { chainId: await client.getChainId(), measuredAt: new Date().toISOString(), capabilities: {}, wallets: [], pairs: [] };
if (report.chainId !== 860621) throw Error('Wrong chain');
for (const [name, code] of Object.entries({ basic: '0x602a60005260206000f3', push0: '0x5f60005260206000f3',
  transient: '0x602a60005d60005c60005260206000f3', mcopy: '0x602a6000526020600060205e60206020f3' })) {
  try { report.capabilities[name] = await client.request({ method: 'eth_call', params: [{ to: target }, 'latest', { [target]: { code } }] }); }
  catch (e) { report.capabilities[name] = { error: e.cause?.message ?? e.shortMessage ?? 'RPC failed' }; }
}
for (const address of ['0xdec8f2B562F9c3830cbe1E43c1cbf66029298E1e', '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1']) {
  const [balance, latest, pending] = await Promise.all([client.getBalance({ address }), client.getTransactionCount({ address }), client.getTransactionCount({ address, blockTag: 'pending' })]);
  report.wallets.push({ address, balancePga: formatEther(balance), latest, pending });
}
for (const [a, b] of [[CHAIN.weth, CHAIN.fist], [CHAIN.weth, CHAIN.usdg], [CHAIN.fist, CHAIN.usdg]]) {
  const pair = await client.readContract({ address: CHAIN.factory2, abi, functionName: 'getPair', args: [a, b] });
  const [token0, token1, reserves, amounts] = await Promise.all([
    client.readContract({ address: pair, abi, functionName: 'token0' }), client.readContract({ address: pair, abi, functionName: 'token1' }),
    client.readContract({ address: pair, abi, functionName: 'getReserves' }),
    client.readContract({ address: CHAIN.router, abi, functionName: 'getAmountsOut', args: [10n ** 18n, [a, b]] }),
  ]);
  const reserveIn = token0.toLowerCase() === a ? reserves[0] : reserves[1], reserveOut = token0.toLowerCase() === a ? reserves[1] : reserves[0];
  const expected = 10n ** 18n * 997n * reserveOut / (reserveIn * 1000n + 10n ** 18n * 997n);
  assert.equal(amounts[1], expected, 'PGPSwap fee changed');
  report.pairs.push({ a, b, pair, token0, token1, reserves, output: amounts[1], fee30BpsMatches: true });
}
report.gasPrice = await client.getGasPrice();
const data = encodeFunctionData({ abi: parseAbi(['function getTokenPricesV2(address,address[]) returns((uint8 status,uint8 source,uint256 mantissa,int32 exponent10,uint256 deviation)[])']),
  functionName: 'getTokenPricesV2', args: [CHAIN.anchorQuoteEngine, [CHAIN.usdg]] });
report.anchorResult = await client.request({ method: 'eth_call', params: [{ to: CHAIN.anchorHandler, data }, 'latest'] });
await fs.mkdir('.tmp/pgp-swap', { recursive: true });
const json = JSON.stringify(report, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2);
await fs.writeFile('.tmp/pgp-swap/protocols.json', json);console.log(json);
