// Read-only: this command has no signing or broadcast implementation.
import fs from 'node:fs/promises';
import { createPublicClient, encodeDeployData, keccak256, toHex } from 'viem';
import { deploymentTransport } from './deployment-transport.mjs';
import { auditRouterNonces, deploymentAccount } from './production-router.mjs';

import { json } from '../robinhood/scripts/validate-chain.mjs';

export async function previewDeployment(profile) {
  const { chainId, chain: CHAIN, create: createFixture } = profile;
  const plan = JSON.parse(await fs.readFile(new URL('./deployments/router-v4.json', import.meta.url), 'utf8'));
  const owner = deploymentAccount('CA_PRIVATE_KEY').address, auxiliary = deploymentAccount('PRIVATE_KEY').address;
  if (owner !== plan.deployer || auxiliary === owner) throw Error('Deployment wallet role mismatch');
  const nonceAudit = await auditRouterNonces(plan, plan.completed);
  const output = new URL('deployment-preview.json', profile.output);
  await fs.mkdir(new URL('./', output), { recursive: true });
  const report = { chainId, measuredAt: new Date().toISOString(), owner, auxiliary, router: plan.address, routerNonce: plan.nonce, nonceAudit, rows: [] };
  async function save() { await fs.writeFile(output, json(report)); }
  if (nonceAudit.some((s) => s.blocked)) { await save();console.log(json(report));throw Error('Nonce audit blocked: no signing, no nonce filling'); }
  const client = createPublicClient({ transport: deploymentTransport(profile) });
  if (await client.getChainId() !== chainId) throw Error('Wrong RPC chain');
  const [latest, pending, gasPrice, ownerBalance, auxiliaryBalance] = await Promise.all([
    client.getTransactionCount({ address: auxiliary }), client.getTransactionCount({ address: auxiliary, blockTag: 'pending' }),
    client.getGasPrice(), client.getBalance({ address: owner }), client.getBalance({ address: auxiliary }),
  ]);
  if (latest !== pending) throw Error('Auxiliary wallet has pending transactions');
  const fixture = await createFixture({ owner, auxiliary, auxiliaryNonce: BigInt(latest) });
  if (fixture.contracts.SwapExecutor.address !== plan.address) throw Error('Frozen router mismatch');
  const frozenRouter = plan.completed[4663];
  const canonical = profile.routerVariant ? fixture.artifacts.CanonicalSwapExecutor : fixture.artifacts.SwapExecutor;
  if (!frozenRouter || !canonical || keccak256(encodeDeployData({ abi: canonical.abi,
    bytecode: canonical.bytecode, args: frozenRouter.constructorArgs })) !== frozenRouter.creationHash) {
    throw Error('Router implementation differs from the frozen cross-chain version');
  }
  if (profile.routerVariant)report.routerVariant = profile.routerVariant;
  report.sourceHash = fixture.artifacts.SwapExecutor.sourceHash;
  report.compiler = fixture.artifacts.SwapExecutor.compiler;
  report.dependencyCodes = await Promise.all(Object.entries(CHAIN).map(async ([name, address]) => {
    const code = await client.getCode({ address });if (!code || code === '0x') throw Error(`Missing dependency ${name}`);
    return { name, address, runtimeHash: keccak256(code) };
  }));
  const gasPriceCap = gasPrice * 2n; // Preview ceiling, recomputed before any later approved deployment.
  const prior = {};
  for (const row of fixture.rows) {
    if (await client.getCode({ address: row.address }) || await client.getTransactionCount({ address: row.address }) !== 0) throw Error(`Occupied target: ${row.name}`);
    const tx = { from: row.deployer, data: row.data, value: toHex(BigInt(row.valueWei)), gasPrice: toHex(gasPriceCap) };
    const overrides = { ...prior, [row.deployer]: { balance: toHex(10n ** 22n), nonce: toHex(row.nonce) } };
    const gas = profile.estimateDeploymentGas ? await profile.estimateDeploymentGas(client, tx, overrides)
      : BigInt(await client.request({ method: 'eth_estimateGas', params: [tx, 'latest', overrides] }));
    const { data, ...publicRow } = row;
    const gasLimit = (gas * 120n + 99n) / 100n;
    const extra = profile.extraFees ? await profile.extraFees(client, { nonce: row.nonce, data, value: BigInt(row.valueWei), gas: gasLimit, gasPrice: gasPriceCap }) : 0n;
    report.rows.push({ ...publicRow, estimatedGas: gas.toString(), gasLimit: gasLimit.toString(),
      ...(profile.extraFees ? { extraFeeEstimateWei: extra.toString(), extraFeeCapWei: (extra * 2n).toString() } : {}) });
    prior[row.address] = fixture.overrides[row.address];
  }
  report.gasPriceWei = gasPrice.toString();report.gasPriceCapWei = gasPriceCap.toString();
  report.budgets = [owner, auxiliary].map((address, i) => {
    const rows = report.rows.filter((r) => r.deployer === address), balance = i ? auxiliaryBalance : ownerBalance;
    const value = rows.reduce((s, r) => s + BigInt(r.valueWei), 0n);
    const estimated = rows.reduce((s, r) => s + BigInt(r.estimatedGas) * gasPrice + BigInt(r.extraFeeEstimateWei ?? 0), value);
    const maximum = rows.reduce((s, r) => s + BigInt(r.gasLimit) * gasPriceCap + BigInt(r.extraFeeCapWei ?? 0), value);
    return { address, balanceWei: balance.toString(), estimatedWei: estimated.toString(), maximumWei: maximum.toString(), shortageWei: (balance < maximum ? maximum - balance : 0n).toString() };
  });
  report.status = report.budgets.some((b) => b.shortageWei !== '0') ? 'needs-funding' : 'ready-for-review';
  report.previewHash = keccak256(toHex(json(report)));
  await save();console.log(json(report));

  return report;
}
