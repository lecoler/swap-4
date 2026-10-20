import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import { keccak256, toHex } from 'viem';
import { COMPILER } from '../ca/swap/robinhood/scripts/compile.mjs';

/** Compile the small quote dependency graph; never writes deployment/production ABI files. */
export async function compileFastPath({ extraSources = {}, contracts = ['FastPathQuoter', 'LayeredPathQuoter', 'FixedRouteQuoter'] } = {}) {
  const sources = { ...extraSources };
  for (const name of ['FastPathQuoter', 'FastPathMath', 'LayeredPathQuoter', 'FixedRouteQuoter', 'SwapTypes', 'SwapMath', 'SwapErrors']) {
    sources[`${name}.sol`] = { content: await fs.readFile(`ca/swap/robinhood/${name}.sol`, 'utf8') };
  }
  const input = { language: 'Solidity', sources, settings: {
    optimizer: { enabled: true, runs: COMPILER.optimizerRuns }, viaIR: COMPILER.viaIR,
    evmVersion: COMPILER.evmVersion, metadata: { appendCBOR: false },
    outputSelection: { '*': Object.fromEntries(contracts.map(name => [name, ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object']])) },
  } };
  const result = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (result.errors ?? []).filter(e => e.severity === 'error');
  if (errors.length) throw Error(errors.map(e => e.formattedMessage).join('\n'));
  const artifacts = {};
  for (const entries of Object.values(result.contracts)) for (const [name, c] of Object.entries(entries)) {
    if (!c.evm?.bytecode.object) continue;
    const runtimeBytes = c.evm.deployedBytecode.object.length / 2;
    if (runtimeBytes > 24576) throw Error(`${name}: runtime too large (${runtimeBytes})`);
    artifacts[name] = { name, abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`, runtime: `0x${c.evm.deployedBytecode.object}`, runtimeBytes,
      sourceHash: keccak256(toHex(JSON.stringify(input))), compiler: COMPILER };
  }
  return artifacts;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const artifacts = await compileFastPath();
  await fs.mkdir('.tmp/fast-path-quoter', { recursive: true });
  for (const [name, artifact] of Object.entries(artifacts)) {
    await fs.writeFile(`.tmp/fast-path-quoter/${name}.json`, JSON.stringify(artifact, null, 2) + '\n');
    console.log(`${name}: ${artifact.runtimeBytes} bytes`);
  }
}
