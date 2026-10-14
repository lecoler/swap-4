import fs from 'node:fs/promises';

import { createPublicClient, createWalletClient, encodeDeployData, keccak256, toHex } from 'viem';
import { deploymentTransport } from './deployment-transport.mjs';

import { auditRouterNonces, deploymentAccount } from './production-router.mjs';
import { TAX_SAMPLE } from './evm-deployment.mjs';
import { json } from '../robinhood/scripts/validate-chain.mjs';

const PLAN = new URL('./deployments/router-v4.json', import.meta.url);
const check = (value, message) => { if (!value) throw Error(message); };
async function read(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}
async function write(file, value) {
  await fs.mkdir(new URL('./', file), { recursive: true });
  const temporary = new URL(file.href + '.tmp');
  await fs.writeFile(temporary, json(value));
  await fs.rename(temporary, file);
}

export function validatePreview(saved, requestedHash, fixture, plan, chainId = 1, routerVariant) {
  const { previewHash, ...payload } = saved;
  check(saved.chainId === chainId && saved.status === 'ready-for-review' && previewHash === requestedHash
    && keccak256(toHex(json(payload))) === previewHash, 'Reviewed preview missing or changed');
  check(saved.owner === plan.deployer && saved.router === plan.address && saved.routerNonce === plan.nonce
    && plan.nonce === 0 && saved.owner !== saved.auxiliary, 'Frozen router or wallet roles changed');
  check(saved.sourceHash === fixture.artifacts.SwapExecutor.sourceHash && saved.rows.length === fixture.rows.length, 'Reviewed artifacts changed');
  const frozen = plan.completed[4663];
  check(saved.routerVariant === routerVariant, 'Router variant changed');
  const canonical = routerVariant ? fixture.artifacts.CanonicalSwapExecutor : fixture.artifacts.SwapExecutor;
  check(frozen && canonical && keccak256(encodeDeployData({ abi: canonical.abi,
    bytecode: canonical.bytecode, args: frozen.constructorArgs })) === frozen.creationHash, 'Frozen router implementation changed');
  for (const [i, row] of fixture.rows.entries()) {
    const expected = saved.rows[i];
    check(Object.entries(row).every(([key, value]) => key === 'data' || json(value) === json(expected[key])), `Reviewed row changed: ${row.name}`);
    check(BigInt(expected.estimatedGas) > 0n && BigInt(expected.gasLimit) >= BigInt(expected.estimatedGas), `Invalid gas limit: ${row.name}`);
  }
  check(BigInt(saved.gasPriceCapWei) > 0n, 'Invalid reviewed gas price');
}

export async function verifyRecord(client, row) {
  const [receipt, tx, code] = await Promise.all([
    client.getTransactionReceipt({ hash: row.transactionHash }), client.getTransaction({ hash: row.transactionHash }), client.getCode({ address: row.address }),
  ]);
  check(receipt.status === 'success' && receipt.contractAddress?.toLowerCase() === row.address.toLowerCase()
    && tx.from.toLowerCase() === row.deployer.toLowerCase() && tx.to === null && tx.nonce === row.nonce && tx.value === BigInt(row.valueWei)
    && keccak256(tx.input) === row.creationHash && code && keccak256(code) === row.runtimeHash, `Deployment receipt/runtime mismatch: ${row.name}`);
  const operator = receipt.operatorFee ?? (receipt.operatorFeeScalar != null && receipt.operatorFeeConstant != null
    ? receipt.gasUsed * BigInt(receipt.operatorFeeScalar) / 1_000_000n + BigInt(receipt.operatorFeeConstant) : 0n);
  // PGP legacy receipts omit effectiveGasPrice; a fixed-price transaction supplies the exact paid price.
  const effectiveGasPrice = receipt.effectiveGasPrice ?? (tx.maxFeePerGas == null ? tx.gasPrice : undefined);
  check(typeof effectiveGasPrice === 'bigint', `Gas price missing: ${row.name}`);
  return { ...row, status: 'confirmed', blockNumber: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(), effectiveGasPrice: effectiveGasPrice.toString(),
    ...(receipt.l1Fee != null ? { l1FeeWei: receipt.l1Fee.toString(), operatorFeeWei: operator.toString() } : {}) };
}

// Journal before broadcasting. A timeout must recover this hash, never sign a replacement automatically.
export async function executeRow({ client, signer, broadcast, row, data, gasPriceCap, persist, chainId = 1, extraFees }) {
  check(signer.address === row.deployer && keccak256(data) === row.creationHash, 'Signer or creation data changed');
  check(await client.getChainId() === chainId, 'RPC chain changed');
  const [latest, pending, price] = await Promise.all([
    client.getTransactionCount({ address: row.deployer }), client.getTransactionCount({ address: row.deployer, blockTag: 'pending' }), client.getGasPrice(),
  ]);
  check(latest === row.nonce && pending === row.nonce, `Nonce changed before signing: ${row.name}`);
  const gasPrice = (price * 120n + 99n) / 100n;
  check(gasPrice <= gasPriceCap, 'Gas price exceeds reviewed cap');
  check(await client.estimateGas({ account: row.deployer, data, value: BigInt(row.valueWei), gasPrice: gasPriceCap }) <= BigInt(row.gasLimit), 'Live gas estimate exceeds reviewed limit');
  if (extraFees) check(await extraFees(client, { nonce: row.nonce, data, value: BigInt(row.valueWei), gas: BigInt(row.gasLimit), gasPrice })
    <= BigInt(row.extraFeeCapWei), 'L1/operator fees exceed reviewed cap');
  const signed = await signer.signTransaction({ chainId, type: 'legacy', nonce: row.nonce, data,
    gas: BigInt(row.gasLimit), gasPrice, value: BigInt(row.valueWei) });
  const record = { ...row, status: 'signed', transactionHash: keccak256(signed), gasPriceWei: gasPrice.toString() };
  await persist(record);
  check(await broadcast(signed) === record.transactionHash, 'Broadcast hash mismatch');
  console.log(json({ name: row.name, status: 'broadcast', transactionHash: record.transactionHash }));
  await client.waitForTransactionReceipt({ hash: record.transactionHash, confirmations: 2, timeout: 60000 });
  const confirmed = await verifyRecord(client, record);
  await persist(confirmed);
  return confirmed;
}

async function verifyBindings(client, fixture, owner, auxiliary, CHAIN) {
  const c = Object.fromEntries(Object.entries(fixture.contracts).map(([name, value]) => [name, value.address]));
  const bindings = {
    SwapExecutor: { owner, wrappedNative: CHAIN.weth }, FixedRouteQuoter: { executor: c.SwapExecutor, wrappedNative: CHAIN.weth },
    PathQuoter: { executor: c.SwapExecutor, quantityQuoter: c.FixedRouteQuoter },
    UniswapV2Adapter: { executor: c.SwapExecutor, factory: CHAIN.factory2 },
    UniswapV3Adapter: { executor: c.SwapExecutor, factory: CHAIN.factory3, quoter: CHAIN.quoter3 },
    UniswapV4Adapter: { executor: c.SwapExecutor, poolManager: CHAIN.manager, router: CHAIN.router, permit2: CHAIN.permit2 },
    PoolClassifier: { marketLens: c.MarketLens }, TokenPriceLens: { marketLens: c.MarketLens, classifier: c.PoolClassifier },
    TaxSimulator: { owner: auxiliary, executor: c.SwapExecutor, quoter: c.FixedRouteQuoter },
  };
  const get = (name, functionName) => client.readContract({ address: c[name], abi: fixture.artifacts[name].abi, functionName });
  for (const [name, fields] of Object.entries(bindings).filter(([name]) => c[name])) for (const [field, expected] of Object.entries(fields)) {
    check((await get(name, field)).toLowerCase() === expected.toLowerCase(), `Binding mismatch: ${name}.${field}`);
  }
  const fee = await get('SwapExecutor', 'getFeeConfig');
  check(fee.bps === 80n && fee.recipient.toLowerCase() === '0x8f12d7c9f691b242a00d47ea4d9cdef4b83d2f88'
    && json(fee.tokens.map((a) => a.toLowerCase())) === json([CHAIN.weth, CHAIN.usdg]), 'Fee configuration mismatch');
  check(await client.getBalance({ address: c.TaxSimulator }) >= TAX_SAMPLE, 'Tax sample reserve missing');
  return fee;
}

export async function main(profile, args = process.argv.slice(2)) {
  const { chainId, slug, network, chain: CHAIN, create: createFixture } = profile;
  const PREVIEW = new URL('deployment-preview.json', profile.output), MANIFEST = new URL('deployments/' + slug + '-production-v1.json', profile.directory);
  const execute = args.includes('--execute'), verifyOnly = args.includes('--verify');
  check(!(execute && verifyOnly), 'Choose execute or verify');
  let manifest = await read(MANIFEST);
  const saved = manifest?.preview ?? await read(PREVIEW), plan = await read(PLAN);
  check(saved && plan, 'Deployment preview required');
  const hash = args[args.indexOf('--preview-hash') + 1];
  const accounts = verifyOnly ? undefined : { owner: deploymentAccount('CA_PRIVATE_KEY'), auxiliary: deploymentAccount('PRIVATE_KEY') };
  if (accounts) check(accounts.owner.address === saved.owner && accounts.auxiliary.address === saved.auxiliary, 'Deployment wallets changed');
  const fixture = await createFixture({ owner: saved.owner, auxiliary: saved.auxiliary, auxiliaryNonce: BigInt(saved.rows[1].nonce) });
  validatePreview(saved, verifyOnly ? saved.previewHash : hash, fixture, plan, chainId, profile.routerVariant);
  const transport = deploymentTransport(profile);
  const client = createPublicClient({ chain: network, transport });
  check(await client.getChainId() === chainId, 'Wrong RPC chain');
  const cap = BigInt(saved.gasPriceCapWei);
  manifest ??= { chainId, status: 'deploying', revision: `${slug}-${saved.sourceHash.slice(0, 12)}-${plan.address.slice(-8)}`,
    owner: saved.owner, auxiliaryDeployer: saved.auxiliary, sourceHash: saved.sourceHash, compiler: saved.compiler,
    preview: saved, contracts: Object.fromEntries(saved.rows.map((r) => [r.name, r.address])), deployments: {} };
  const persist = async (row) => {
    manifest.deployments[row.name] = row; await write(MANIFEST, manifest);
    if (row.name === 'SwapExecutor' && row.status === 'confirmed') { plan.completed[chainId] = row; await write(PLAN, plan); }
  };
  for (const row of saved.rows) {
    const recorded = manifest.deployments[row.name];
    if (recorded) {
      check(Object.entries(row).every(([k, value]) => json(value) === json(recorded[k])), 'Recorded deployment differs from preview');
      const confirmed = await verifyRecord(client, recorded);
      if (execute || verifyOnly) await persist(confirmed);
    } else {
      check(!verifyOnly, `Missing deployed contract: ${row.name}`);
      const code = await client.getCode({ address: row.address });
      check((!code || code === '0x') && await client.getTransactionCount({ address: row.address }) === 0, `Target occupied: ${row.name}`);
    }
  }
  const audit = async () => {
    const states = await auditRouterNonces(plan, { ...plan.completed, ...(manifest.deployments.SwapExecutor?.status === 'confirmed' ? { [chainId]: manifest.deployments.SwapExecutor } : {}) });
    if (states.some((s) => s.blocked)) { console.log(json({ nonceAudit: states }));throw Error('Cross-chain nonce audit blocked; no automatic nonce filling'); }
  };
  await audit();
  for (const d of saved.dependencyCodes) {
    const code = await client.getCode({ address: d.address });
    check(code && keccak256(code) === d.runtimeHash, `Protocol dependency changed: ${d.name}`);
  }
  for (const address of [saved.owner, saved.auxiliary]) {
    const remaining = saved.rows.filter((r) => r.deployer === address && !manifest.deployments[r.name]);
    if (!remaining.length) continue;
    const [latest, pending, balance] = await Promise.all([client.getTransactionCount({ address }), client.getTransactionCount({ address, blockTag: 'pending' }), client.getBalance({ address })]);
    check(latest === remaining[0].nonce && latest === pending, 'Deployment nonce changed');
    check(balance >= remaining.reduce((sum, r) => sum + BigInt(r.valueWei) + BigInt(r.gasLimit) * cap + BigInt(r.extraFeeCapWei ?? 0), 0n), 'Insufficient balance for reviewed cap');
  }
  check(await client.getGasPrice() * 120n / 100n <= cap, 'Current gas price exceeds reviewed cap');
  if (!execute && !verifyOnly) { console.log(json({ status: 'ready', previewHash: saved.previewHash, contracts: manifest.contracts }));return; }
  if (execute) {
    await write(MANIFEST, manifest);
    const wallet = createWalletClient({ chain: network, transport });
    for (const row of saved.rows.filter((r) => !manifest.deployments[r.name])) {
      await audit();
      await executeRow({ client, signer: row.name === 'SwapExecutor' ? accounts.owner : accounts.auxiliary,
        broadcast: (signed) => wallet.sendRawTransaction({ serializedTransaction: signed }), row,
        data: fixture.rows.find((r) => r.name === row.name).data, gasPriceCap: cap, persist, chainId, extraFees: profile.extraFees });
    }
  }
  manifest.feeConfig = await verifyBindings(client, fixture, saved.owner, saved.auxiliary, CHAIN);
  if (profile.verifyBindings) await profile.verifyBindings(client, fixture);
  manifest.status = 'complete'; manifest.verifiedAt = new Date().toISOString();
  manifest.gasCostWei = Object.values(manifest.deployments).reduce((s, r) => s + BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice)
    + BigInt(r.l1FeeWei ?? 0) + BigInt(r.operatorFeeWei ?? 0), 0n).toString();
  await write(MANIFEST, manifest);
  console.log(json({ status: manifest.status, contracts: manifest.contracts, gasCostWei: manifest.gasCostWei, reserveWei: TAX_SAMPLE.toString() }));
}
