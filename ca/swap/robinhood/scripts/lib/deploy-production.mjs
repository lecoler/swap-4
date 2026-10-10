import path from 'node:path';
import { createWalletClient, encodeDeployData, formatEther, getAddress, getContractAddress, http, keccak256, toHex } from 'viem';
import { bytesToHex, createAccount, createAddressFromString, hexToBytes } from '@ethereumjs/util';
import { ROOT } from '../compile.mjs';
import { CHAIN, NAMES, deploymentArgs, json, word } from '../validate-chain.mjs';
import { HELPER_NAMES, helperArtifacts } from './market-helpers.mjs';
import { MARKET_NAMES, marketArgs } from './deploy-markets.mjs';
import { TAX_SAMPLE } from './tax-simulator.mjs';
import { localVM } from '../../test/vm.mjs';
import { auditRouterNonces, deploymentAccount } from '../../../shared/production-router.mjs';

export const PRODUCTION_FILE = 'deployments/robinhood-production-v1.json';
const PREVIEW = path.resolve(ROOT, '../../../.tmp/production-router-preview.json');
const PLAN = path.resolve(ROOT, '../shared/deployments/router-v4.json');
const DEPLOY_NAMES = [...NAMES.filter(n => n !== 'CandidatePools'), 'PonsV2CurveAdapter', 'FlapCurveAdapter', 'TaxSimulator'];

export async function deployProduction(ctx) {
  const { execute, verifyOnly, requestedHash, publicClient: client, chain, RPC, GAS_PRICE_CAP, TOTAL_COST_CAP, readJson, writeJson, check } = ctx;
  check(await client.getChainId() === 4663, 'RPC chain mismatch');
  const file = path.join(ROOT, PRODUCTION_FILE);
  let manifest = await readJson(file);
  const accounts = verifyOnly ? null : { ca: deploymentAccount('CA_PRIVATE_KEY'), auxiliary: deploymentAccount('PRIVATE_KEY') };
  const owner = accounts?.ca.address ?? manifest?.owner, auxiliary = accounts?.auxiliary.address ?? manifest?.auxiliaryDeployer;
  check(owner && auxiliary && owner !== auxiliary, 'Formal router and auxiliary deployers must differ');
  const plan = await readJson(PLAN) ?? { version: 4, deployer: owner, nonce: 0, address: getContractAddress({ from: owner, nonce: 0n }), completed: {} };
  check(plan.deployer === owner, 'CA_PRIVATE_KEY does not match the frozen router plan');
  check(!manifest || (manifest.owner === owner && manifest.auxiliaryDeployer === auxiliary), 'Recorded deployers changed');
  const completed = { ...plan.completed };
  if (manifest?.deployments.SwapExecutor) completed[4663] = manifest.deployments.SwapExecutor;
  const nonceStates = await auditRouterNonces(plan, completed);
  console.log(json({ routerNonceAudit: nonceStates }));
  check(nonceStates.every(s => !s.blocked), 'Nonce/address preflight failed; stop and report the required user actions');
  const artifacts = await helperArtifacts([...new Set([...NAMES, ...MARKET_NAMES, 'TaxSimulator'])]);
  check(!manifest || manifest.sourceHash === artifacts.SwapExecutor.sourceHash, 'Production sources changed; do not overwrite the deployment');
  const core = await readJson(path.join(ROOT, 'deployments/robinhood-mainnet-v9.json'));
  const market = await readJson(path.join(ROOT, 'deployments/robinhood-markets-v2.json'));
  check(core?.status === 'complete' && market?.status === 'complete', 'Verified reuse manifests missing');
  const reused = { CandidatePools: core.deployments.CandidatePools, ...Object.fromEntries(HELPER_NAMES.map(n => [n, market.deployments[n]])) };
  const codes = {};
  for (const [name, record] of Object.entries(reused)) {
    const creation = encodeDeployData({ abi: artifacts[name].abi, bytecode: artifacts[name].bytecode, args: record.constructorArgs });
    check(keccak256(creation) === record.creationHash, `Reused creation differs: ${name}`);
    const code = await client.getCode({ address: record.address });
    check(code && keccak256(code) === record.runtimeHash, `Reused runtime differs: ${name}`);
    codes[record.address] = code;
  }
  const auxNonce = manifest?.auxiliaryStartNonce ?? await client.getTransactionCount({ address: auxiliary, blockTag: 'pending' });
  const v = await localVM(artifacts, { sender: owner, nonce: BigInt(plan.nonce) });
  await v.vm.stateManager.putAccount(createAddressFromString(auxiliary), createAccount({ nonce: BigInt(auxNonce), balance: 10n ** 30n }));
  for (const a of [...Object.values(CHAIN), ...marketArgs('PonsV2CurveAdapter', {}, plan.address).slice(1), marketArgs('FlapCurveAdapter', {}, plan.address)[1]]) {
    await v.vm.stateManager.putCode(createAddressFromString(a), hexToBytes('0x00'));
    if (a !== CHAIN.nvda) check((await client.getCode({ address: a }))?.length > 2, `Missing protocol dependency: ${a}`);
  }
  for (const [address, code] of Object.entries(codes)) await v.vm.stateManager.putCode(createAddressFromString(address), hexToBytes(code));
  const contracts = Object.fromEntries(Object.entries(reused).map(([name, r]) => [name, { address: r.address }]));
  const prior = {}, rows = [];
  const saved = execute ? await readJson(PREVIEW) : null;
  if (execute) {
    check(saved?.previewHash === requestedHash, 'Execution requires the saved reviewed preview');
    const { previewHash, ...payload } = saved;
    check(keccak256(toHex(json(payload))) === previewHash, 'Saved preview content changed');
  }
  for (let i = 0; i < DEPLOY_NAMES.length; i++) {
    const name = DEPLOY_NAMES[i], artifact = artifacts[name], deployer = i === 0 ? owner : auxiliary;
    const nonce = i === 0 ? plan.nonce : Number(auxNonce) + i - 1;
    const args = name === 'TaxSimulator' ? [auxiliary, contracts.SwapExecutor.address, contracts.FixedRouteQuoter.address]
      : name.endsWith('CurveAdapter') ? marketArgs(name, contracts, plan.address) : deploymentArgs(name, contracts, owner);
    const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args });
    const value = name === 'TaxSimulator' ? TAX_SAMPLE : 0n;
    const result = await v.raw({ from: deployer, data, value });
    const address = getAddress(result.createdAddress.toString());
    check(address === getContractAddress({ from: deployer, nonce: BigInt(nonce) }), `Local CREATE mismatch: ${name}`);
    contracts[name] = { address };
    const stateAddress = createAddressFromString(address), stateDiff = {};
    for (let slot = 0n; slot < 64n; slot++) {
      const val = bytesToHex(await v.vm.stateManager.getStorage(stateAddress, hexToBytes(word(slot))));
      if (val !== '0x') stateDiff[word(slot)] = '0x' + val.slice(2).padStart(64, '0');
    }
    if (name === 'SwapExecutor') {
      const layout = artifact.storageLayout, config = layout.storage.find(s => s.label === 'config');
      const tokens = layout.types[config.type].members.find(s => s.label === 'tokens');
      const base = BigInt(keccak256(word(BigInt(config.slot) + BigInt(tokens.slot))));
      for (let j = 0n; j < 2n; j++) stateDiff[word(base + j)] = '0x' + bytesToHex(await v.vm.stateManager.getStorage(stateAddress, hexToBytes(word(base + j)))).slice(2).padStart(64, '0');
    }
    const runtime = bytesToHex(await v.vm.stateManager.getCode(stateAddress));
    const row = { name, address, deployer, nonce, constructorArgs: args, valueWei: value.toString(), creationHash: keccak256(data), runtimeHash: keccak256(runtime) };
    const record = manifest?.deployments[name], code = await client.getCode({ address });
    if (record) {
      const [receipt, tx] = await Promise.all([client.getTransactionReceipt({ hash: record.transactionHash }), client.getTransaction({ hash: record.transactionHash })]);
      check(receipt.status === 'success' && receipt.contractAddress?.toLowerCase() === address.toLowerCase()
        && tx.from.toLowerCase() === deployer.toLowerCase() && tx.nonce === nonce && tx.to === null && tx.value === value
        && keccak256(tx.input) === row.creationHash && code && keccak256(code) === row.runtimeHash, `Recorded deployment mismatch: ${name}`);
      Object.assign(record, { status: 'confirmed', gasUsed: receipt.gasUsed.toString(), blockNumber: receipt.blockNumber.toString(), effectiveGasPrice: receipt.effectiveGasPrice.toString() });
      rows.push({ ...row, estimatedGas: record.estimatedGas, gasLimit: record.gasLimit });
    } else {
      check(!verifyOnly && (!code || code === '0x') && await client.getTransactionCount({ address }) === 0, `Address occupied or deployment missing: ${name}`);
      const estimate = BigInt(await client.request({ method: 'eth_estimateGas', params: [{ from: deployer, data, value: toHex(value), gasPrice: toHex(GAS_PRICE_CAP) }, 'latest', { ...prior, [deployer]: { balance: toHex(10n ** 20n), nonce: toHex(nonce) } }] }));
      const reviewed = saved?.rows.find(r => r.name === name);
      if (execute) check(reviewed && Object.keys(row).every(k => json(row[k]) === json(reviewed[k])) && estimate <= BigInt(reviewed.gasLimit), `Reviewed deployment changed: ${name}`);
      rows.push({ ...row, estimatedGas: reviewed?.estimatedGas ?? estimate.toString(), gasLimit: reviewed?.gasLimit ?? ((estimate * 120n + 99n) / 100n).toString() });
    }
    prior[address] = { code: runtime, stateDiff, ...(value ? { balance: toHex(value) } : {}) };
  }
  const addresses = Object.fromEntries(Object.entries(contracts).map(([name, c]) => [name, c.address]));
  const maximum = rows.reduce((n, r) => n + BigInt(r.valueWei) + BigInt(r.gasLimit) * GAS_PRICE_CAP, 0n);
  check(maximum <= TOTAL_COST_CAP, 'Production deployment exceeds total cost cap');
  const preview = { chainId: 4663, owner, auxiliaryDeployer: auxiliary, routerPlan: { deployer: plan.deployer, nonce: plan.nonce, address: plan.address },
    auxiliaryStartNonce: Number(auxNonce), sourceHash: artifacts.SwapExecutor.sourceHash, gasPriceCapWei: GAS_PRICE_CAP.toString(), maximumCostWei: maximum.toString(), rows };
  const previewHash = keccak256(toHex(json(preview)));
  if (execute) check(previewHash === requestedHash, 'Preview changed');
  for (const deployer of [owner, auxiliary]) {
    const remaining = rows.filter(r => r.deployer === deployer && !manifest?.deployments[r.name]);
    if (remaining.length) {
      const [latest, pending, balance] = await Promise.all([client.getTransactionCount({ address: deployer, blockTag: 'latest' }), client.getTransactionCount({ address: deployer, blockTag: 'pending' }), client.getBalance({ address: deployer })]);
      check(latest === pending && latest === remaining[0].nonce, `Deployment nonce changed: ${deployer}`);
      check(balance >= remaining.reduce((n, r) => n + BigInt(r.valueWei) + BigInt(r.gasLimit) * GAS_PRICE_CAP, 0n), `Insufficient deployment balance: ${deployer}`);
    }
  }
  const gasPrice = await client.getGasPrice();
  check(gasPrice <= GAS_PRICE_CAP, 'Gas price exceeds cap');
  if (!verifyOnly) { await writeJson(PREVIEW, { ...preview, previewHash }); await writeJson(PLAN, plan); }
  console.log(json({ mode: verifyOnly ? 'verify' : execute ? 'execute' : 'preview', previewHash, contracts: addresses, owner, auxiliaryDeployer: auxiliary,
    estimatedGasCostEth: formatEther(rows.reduce((n, r) => n + BigInt(r.estimatedGas) * gasPrice, 0n)), reserveEth: formatEther(TAX_SAMPLE), maximumCostEth: formatEther(maximum) }));
  if (!execute && !verifyOnly) return;
  manifest ??= { ...preview, compiler: artifacts.SwapExecutor.compiler, status: 'deploying', contracts: addresses, deployments: {}, reused };
  await writeJson(file, manifest);
  for (const row of rows.filter(r => !manifest.deployments[r.name])) {
    check(execute, 'Incomplete production deployment');
    if (row.name === 'SwapExecutor') {
      const fresh = await auditRouterNonces(plan, completed);
      check(fresh.every(s => !s.blocked), `Cross-chain nonce changed: ${json(fresh)}`);
    }
    const [latest, pending] = await Promise.all([client.getTransactionCount({ address: row.deployer, blockTag: 'latest' }), client.getTransactionCount({ address: row.deployer, blockTag: 'pending' })]);
    check(latest === row.nonce && pending === row.nonce, 'Nonce changed; stopped before signing');
    const account = row.name === 'SwapExecutor' ? accounts.ca : accounts.auxiliary;
    const data = encodeDeployData({ abi: artifacts[row.name].abi, bytecode: artifacts[row.name].bytecode, args: row.constructorArgs });
    const price = await client.getGasPrice() * 120n / 100n;
    check(price <= GAS_PRICE_CAP, 'Gas price exceeds reviewed cap');
    check(await client.estimateGas({ account: row.deployer, data, value: BigInt(row.valueWei), gasPrice: GAS_PRICE_CAP }) <= BigInt(row.gasLimit), 'Live estimate exceeds reviewed gas');
    const signed = await account.signTransaction({ chainId: 4663, type: 'legacy', nonce: row.nonce, gas: BigInt(row.gasLimit), gasPrice: price, value: BigInt(row.valueWei), data });
    const transactionHash = keccak256(signed);
    manifest.deployments[row.name] = { ...row, status: 'signed', transactionHash };
    await writeJson(file, manifest);
    const wallet = createWalletClient({ account, chain, transport: http(RPC, { retryCount: 0, timeout: 60000 }) });
    check(await wallet.sendRawTransaction({ serializedTransaction: signed }) === transactionHash, 'Broadcast hash mismatch');
    const receipt = await client.waitForTransactionReceipt({ hash: transactionHash, timeout: 120000 });
    check(receipt.status === 'success' && receipt.contractAddress?.toLowerCase() === row.address.toLowerCase(), `Deployment failed: ${row.name}; nonce consumed, stop`);
    check(keccak256(await client.getCode({ address: row.address })) === row.runtimeHash, `Runtime mismatch: ${row.name}`);
    Object.assign(manifest.deployments[row.name], { status: 'confirmed', blockNumber: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(), effectiveGasPrice: receipt.effectiveGasPrice.toString() });
    await writeJson(file, manifest);
    console.log(json({ name: row.name, address: row.address, transactionHash, gasUsed: receipt.gasUsed }));
    if (row.name === 'SwapExecutor') { plan.completed[4663] = manifest.deployments.SwapExecutor; await writeJson(PLAN, plan); }
  }
  const read = (name, functionName) => client.readContract({ address: addresses[name], abi: artifacts[name].abi, functionName });
  const bindings = { SwapExecutor: { owner, wrappedNative: CHAIN.weth }, FixedRouteQuoter: { executor: plan.address, wrappedNative: CHAIN.weth },
    PathQuoter: { executor: plan.address, quantityQuoter: addresses.FixedRouteQuoter },
    UniswapV2Adapter: { executor: plan.address, factory: CHAIN.factory2 }, UniswapV3Adapter: { executor: plan.address, factory: CHAIN.factory3, quoter: CHAIN.quoter3 },
    UniswapV4Adapter: { executor: plan.address, poolManager: CHAIN.manager, router: CHAIN.router, permit2: CHAIN.permit2 },
    PonsV2CurveAdapter: { executor: plan.address, factory: marketArgs('PonsV2CurveAdapter', {}, plan.address)[1] },
    FlapCurveAdapter: { executor: plan.address, portal: marketArgs('FlapCurveAdapter', {}, plan.address)[1] },
    TaxSimulator: { owner: auxiliary, executor: plan.address, quoter: addresses.FixedRouteQuoter } };
  for (const [name, fields] of Object.entries(bindings)) for (const [field, expected] of Object.entries(fields)) check((await read(name, field)).toLowerCase() === expected.toLowerCase(), `Binding mismatch: ${name}.${field}`);
  check(Number(await read('FlapCurveAdapter', 'getterVersion')) === 8, 'Flap getter version mismatch');
  const fee = await read('SwapExecutor', 'getFeeConfig');
  check(fee.bps === 80n && fee.recipient.toLowerCase() === '0x8f12d7c9f691b242a00d47ea4d9cdef4b83d2f88'
    && json(fee.tokens.map(a => a.toLowerCase())) === json([CHAIN.weth, CHAIN.usdg]), 'Fee configuration mismatch');
  check(await client.getBalance({ address: addresses.TaxSimulator }) >= TAX_SAMPLE, 'Tax reserve missing');
  manifest.status = 'complete'; manifest.verifiedAt = new Date().toISOString(); manifest.feeConfig = fee;
  await writeJson(file, manifest);
  plan.completed[4663] = manifest.deployments.SwapExecutor; await writeJson(PLAN, plan);
  const all = { ...reused, ...manifest.deployments }, revision = `robinhood-${manifest.sourceHash.slice(0, 12)}-${plan.address.slice(-8)}`;
  await writeJson(path.join(ROOT, 'deployments/robinhood-mainnet-v10.json'), { chainId: 4663, revision, status: 'complete', owner, auxiliaryDeployer: auxiliary, sourceHash: manifest.sourceHash, compiler: manifest.compiler,
    contracts: Object.fromEntries(NAMES.map(n => [n, addresses[n]])), deployments: Object.fromEntries(NAMES.map(n => [n, all[n]])), capabilities: core.capabilities, feeConfig: fee });
  await writeJson(path.join(ROOT, 'deployments/robinhood-markets-v3.json'), { ...market, revision: `${revision}-markets`, sourceHash: manifest.sourceHash, executor: plan.address,
    contracts: Object.fromEntries(MARKET_NAMES.map(n => [n, addresses[n]])), deployments: Object.fromEntries(MARKET_NAMES.map(n => [n, all[n]])) });
  await writeJson(path.join(ROOT, 'deployments/robinhood-tax-simulator-v2.json'), { ...manifest.deployments.TaxSimulator, chainId: 4663, revision: `${revision}-tax`, status: 'complete', sourceHash: manifest.sourceHash,
    owner: auxiliary, executor: plan.address, quoter: addresses.FixedRouteQuoter, nativeSampleAmount: TAX_SAMPLE.toString() });
  console.log('Production runtimes, signer roles, bindings, fees and reserve verified; frontend is ready to generate.');
}
