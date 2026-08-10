import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

const ENDPOINT = 'https://app.muskcloud.club/swap/getTuDog?chainId=56&lang=zh-cn';
const FIXTURE_ROOT = resolve(process.cwd(), 'tests/fixtures/static-data');
const ROOT = resolve(process.cwd(), '.tmp/generated-static-data');
const CHAIN_ID = 56;
const VERSION = '2026-07-13.internal-test.1';
const UPDATED_AT = '2026-07-13T00:00:00Z';
const INTERNAL_SAMPLE_ADDRESSES = new Set([
  '0x1df197d03967ed707e5aabc2c6cf0c0d62cb7777',
  '0x296cfec7b3808283f0ba1521be1441bf2c051333',
  '0xbe9142312e965c87e617de48aaf1c0475c809747',
]);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function statusFromDogStatus(value) {
  if (value === '1') return 'launched';
  if (value === '0') return 'pending_launch';
  return 'presale';
}

function extractQqGroups(description) {
  const groups = description
    .split(/\r?\n/u)
    .filter((line) => /QQ|群/u.test(line) && !/腾讯会议/u.test(line))
    .flatMap((line) => line.match(/\d{7,12}/gu) ?? []);
  return [...new Set(groups)];
}

async function fetchBytes(url) {
  const response = await fetch(url, {
    headers: {
      accept: '*/*',
      'user-agent': 'Mozilla/5.0 MuskSwap test fixture generator',
    },
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') ?? '',
  };
}

async function writeContentAddressedJson(kind, prefix, payload) {
  const bytes = jsonBytes(payload);
  const hash = sha256(bytes);
  const relativeUrl = `/data/${kind}/${prefix}${hash}.json`;
  await writeFile(resolve(ROOT, relativeUrl.slice(1)), bytes);
  return { hash, relativeUrl };
}

async function main() {
  await rm(ROOT, { recursive: true, force: true });
  await cp(FIXTURE_ROOT, ROOT, { recursive: true });
  const manifestPath = resolve(ROOT, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const currentTokenEntry = manifest.resources.tokenLists[String(CHAIN_ID)];
  const currentTokenList = JSON.parse(await readFile(resolve(ROOT, currentTokenEntry.url.slice(1)), 'utf8'));
  const { bytes: responseBytes } = await fetchBytes(ENDPOINT);
  const response = JSON.parse(responseBytes.toString('utf8'));
  if (response.code !== 200 || !Array.isArray(response.rows) || response.rows.length === 0) {
    throw new Error('TuDog response is invalid or empty');
  }

  const iconDirectory = resolve(ROOT, 'data/token-icons', String(CHAIN_ID));
  await mkdir(iconDirectory, { recursive: true });
  const generated = [];
  for (const row of response.rows) {
    if (row.chainId !== String(CHAIN_ID)) throw new Error(`Unexpected chainId ${row.chainId}`);
    const { bytes, contentType } = await fetchBytes(row.tokenLogoUrl);
    if (!contentType.toLowerCase().startsWith('image/')) throw new Error(`${row.tokenLogoUrl} is not an image`);
    const sourceExtension = extname(new URL(row.tokenLogoUrl).pathname).toLowerCase();
    if (sourceExtension === '.avif' || contentType.toLowerCase().startsWith('image/avif')) {
      throw new Error(`${row.tokenLogoUrl} uses AVIF, which is outside the legacy browser baseline`);
    }
    const extension = /^\.(?:png|jpg|jpeg|webp|svg)$/u.test(sourceExtension) ? sourceExtension : '.png';
    const hash = sha256(bytes);
    const logoUrl = `/data/token-icons/${CHAIN_ID}/${hash}${extension}`;
    await writeFile(resolve(ROOT, logoUrl.slice(1)), bytes);
    generated.push({ row, logoUrl });
  }

  const rankingItems = generated.map(({ row, logoUrl }) => {
    const description = String(row.tokenInfo ?? '').trim();
    const qqGroups = extractQqGroups(description);
    const twitterUrls = row.x ? [row.x] : [];
    const telegramUrls = row.tg ? [row.tg] : [];
    const otherUrls = row.officialLink ? [row.officialLink] : [];
    return {
      address: row.tokenAddress,
      logoUrl,
      symbol: row.tokenSymbol,
      status: statusFromDogStatus(row.dogStatus),
      description,
      visible: true,
      isInternal: INTERNAL_SAMPLE_ADDRESSES.has(row.tokenAddress.toLowerCase()),
      ...(twitterUrls.length ? { twitterUrls } : {}),
      ...(telegramUrls.length ? { telegramUrls } : {}),
      ...(qqGroups.length ? { qqGroups } : {}),
      ...(otherUrls.length ? { otherUrls } : {}),
    };
  });

  const rankingPayload = {
    schemaVersion: 1,
    chainId: CHAIN_ID,
    version: VERSION,
    updatedAt: UPDATED_AT,
    items: rankingItems,
  };
  const ranking = await writeContentAddressedJson('token-ranking', `${CHAIN_ID}.`, rankingPayload);

  const knownAddresses = new Set(currentTokenList.tokens.map((token) => token.address.toLowerCase()));
  const tokens = [...currentTokenList.tokens];
  for (const { row, logoUrl } of generated) {
    if (knownAddresses.has(row.tokenAddress.toLowerCase())) continue;
    knownAddresses.add(row.tokenAddress.toLowerCase());
    tokens.push({
      address: row.tokenAddress,
      symbol: row.tokenSymbol,
      name: row.tokenName,
      decimals: Number(row.tokenDecimals),
      logoUrl,
      visible: true,
    });
  }
  const tokenListPayload = {
    schemaVersion: 1,
    chainId: CHAIN_ID,
    version: VERSION,
    updatedAt: UPDATED_AT,
    tokens,
  };
  const tokenList = await writeContentAddressedJson('token-list', `${CHAIN_ID}.`, tokenListPayload);

  manifest.revision = VERSION;
  manifest.updatedAt = UPDATED_AT;
  manifest.resources.tokenRankings[String(CHAIN_ID)] = {
    version: VERSION,
    hash: ranking.hash,
    url: ranking.relativeUrl,
  };
  manifest.resources.tokenLists[String(CHAIN_ID)] = {
    version: VERSION,
    hash: tokenList.hash,
    url: tokenList.relativeUrl,
  };
  await writeFile(manifestPath, jsonBytes(manifest));
  process.stdout.write(`Generated ${rankingItems.length} BSC ranking items from ${ENDPOINT}\n`);
}

await main();
