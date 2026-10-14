import fs from 'node:fs/promises';
import { createPublicClient, http, parseAbi, getAddress, keccak256 } from 'viem';

// Public, read-only dependencies. No environment files or signing keys are loaded.
const client = createPublicClient({ transport: http('https://bsc-rpc.publicnode.com', { retryCount: 0, timeout: 20000 }) });
const addresses = {
  uniV2Factory: '0x8909dc15e40173ff4699343b6eb8132c65e18ec6', uniV3Factory: '0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7',
  uniV3Quoter: '0x78d78e420da98ad378d7799be8f4af69033eb077', uniV4Manager: '0x28e2ea090877bf75740558f6bfb36a5ffee9e9df',
  uniV4StateView: '0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4', uniV4Router: '0xdc264714f68d84cf29bc605589405e78bdbe7c9f',
  pancakeV2Factory: '0xca143ce32fe78f1f7019d7d551a6402fc5350c73', pancakeV3Factory: '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865',
  pancakeV3Deployer: '0x41ff9aa7e16b8b1a8a8dc4f0efacd93d02d071c9', pancakeV3Quoter: '0xb048bbc1ee6b733fffcfb9e9cef7375518e25997',
  fourHelper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034', fourV1: '0xec4549cadce5da21df6e6422d448034b5233bfbc',
  fourV2: '0x5c952063c7fc8610ffdb798152d69f0b9550762b', fourSeller: '0x1c5c254efd04c51357f59667532e307bad9bd823',
  openFour: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3', openFourTools: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
  flap: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0', cheese: '0xd9cce715619fa9082d21375b6b37a3a0d99138f4',
  bnbUsd: '0x0567f2323251f0aab15c8dfb1967e4e8a7d42aee',
  infinityVault: '0x238a358808379702088667322f80ac48bad5e6c4', infinityCL: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b',
  infinityBin: '0xc697d2898e0d09264376196696c51d7abbbaa4a9', infinityRouter: '0xd9c500dff816a1da21a48a732d3498bf09dc9aeb',
};
const report = { chainId: await client.getChainId(), block: Number(await client.getBlockNumber()), code: {}, factories: {}, four: [], wallets: {} };
if (report.chainId !== 56) throw Error('Wrong chain');
for (const [name, raw] of Object.entries(addresses)) {
  const address = getAddress(raw), code = await client.getCode({ address });
  report.code[name] = { address, bytes: code ? (code.length - 2) / 2 : 0, hash: keccak256(code ?? '0x') };
}
const factoryAbi = parseAbi(['function feeAmountTickSpacing(uint24) view returns(int24)', 'function poolDeployer() view returns(address)']);
for (const key of ['uniV3Factory', 'pancakeV3Factory']) {
  const fees = {};
  for (const fee of [100, 200, 300, 400, 500, 2500, 3000, 10000]) fees[fee] = await client.readContract({ address: addresses[key], abi: factoryAbi, functionName: 'feeAmountTickSpacing', args: [fee] });
  report.factories[key] = { fees };
}
report.factories.pancakeV3Factory.deployer = await client.readContract({ address: addresses.pancakeV3Factory, abi: factoryAbi, functionName: 'poolDeployer' });
const helper = parseAbi(['function getTokenInfo(address) view returns(uint256,address,address,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,bool)']);
report.openFour = [];
for (const token of ['0xdab2eed4f4fd5eba93de7823d00b1369011352dc', '0x65c9d11754015f345ecb7ec6b902b1be72f1d2ad']) {
  try { report.openFour.push({ token, phase: await client.readContract({ address: token, abi: parseAbi(['function tokenPhase() view returns(uint8)']), functionName: 'tokenPhase' }) }); } catch { report.openFour.push({ token, failed: true }); }
}
for (const token of ['0xc51e7ffeea54a40c46fdff5cb50d08b499d5ffff', '0x7122eed1bc090e1b9e7dceb56b9bbb911e294444']) {
  const v = await client.readContract({ address: addresses.fourHelper, abi: helper, functionName: 'getTokenInfo', args: [token] });
  report.four.push({ token, version: v[0], manager: v[1], quote: v[2], migrated: v[11], offers: v[7], maxOffers: v[8] });
}
for (const address of ['0xdec8f2b562f9c3830cbe1e43c1cbf66029298e1e', '0xad9ed10fac1926001fec9f84bf39625f671bd4d1']) {
  const [nonce, pending, balance] = await Promise.all([client.getTransactionCount({ address }), client.getTransactionCount({ address, blockTag: 'pending' }), client.getBalance({ address })]);
  report.wallets[address] = { nonce, pending, balanceWei: balance };
}
await fs.mkdir('.tmp/bsc-swap', { recursive: true });
const json = JSON.stringify(report, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2);
await fs.writeFile('.tmp/bsc-swap/protocols.json', json + '\n');
console.log(json);
