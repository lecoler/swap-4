import { readFile, writeFile } from 'node:fs/promises';

const RELEASE_VERSION_PATTERN = /^v(\d{8})\.([1-9]\d*)$/;

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function formatLocalReleaseDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('Release date is invalid.');
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
}

export function parseReleaseVersion(version) {
  if (typeof version !== 'string') return undefined;
  const match = RELEASE_VERSION_PATTERN.exec(version);
  if (!match) return undefined;
  return { date: match[1], sequence: Number(match[2]) };
}

export function nextReleaseVersion(currentVersion, now = new Date()) {
  const date = formatLocalReleaseDate(now);
  const current = parseReleaseVersion(currentVersion);
  const sequence = current?.date === date ? current.sequence + 1 : 1;
  return `v${date}.${sequence}`;
}

export function parseReleaseVersionFile(source) {
  let payload;
  try {
    payload = JSON.parse(source);
  } catch {
    throw new Error('public/version.json is not valid JSON.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('public/version.json must contain a version object.');
  }
  const parsed = parseReleaseVersion(payload.version);
  if (!parsed) throw new Error('public/version.json contains an invalid release version.');
  return payload.version;
}

export async function updateReleaseVersionFile(filePath, now = new Date()) {
  let currentVersion;
  try {
    currentVersion = parseReleaseVersionFile(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') {
      currentVersion = undefined;
    } else {
      throw error;
    }
  }

  const version = nextReleaseVersion(currentVersion, now);
  await writeFile(filePath, `${JSON.stringify({ version }, null, 2)}\n`, 'utf8');
  return version;
}
