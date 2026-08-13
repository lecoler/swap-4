import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  formatLocalReleaseDate,
  nextReleaseVersion,
  parseReleaseVersion,
  parseReleaseVersionFile,
  updateReleaseVersionFile,
} from '../../scripts/lib/release-version.mjs';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => (
    rm(directory, { force: true, recursive: true })
  )));
});

describe('release version', () => {
  it('formats the machine-local date without using UTC', () => {
    expect(formatLocalReleaseDate(new Date(2026, 7, 13, 23, 59, 59))).toBe('20260813');
  });

  it('increments the same local day and resets on a new day', () => {
    const now = new Date(2026, 7, 13, 9, 30, 0);
    expect(nextReleaseVersion('v20260813.1', now)).toBe('v20260813.2');
    expect(nextReleaseVersion('v20260813.12', now)).toBe('v20260813.13');
    expect(nextReleaseVersion('v20260812.8', now)).toBe('v20260813.1');
    expect(nextReleaseVersion(undefined, now)).toBe('v20260813.1');
  });

  it('rejects malformed version files', () => {
    expect(parseReleaseVersion('v20260813.1')).toEqual({ date: '20260813', sequence: 1 });
    expect(parseReleaseVersion('20260813.1')).toBeUndefined();
    expect(parseReleaseVersion('v20260813.0')).toBeUndefined();
    expect(() => parseReleaseVersionFile('{')).toThrow('not valid JSON');
    expect(() => parseReleaseVersionFile('{"version":"latest"}')).toThrow('invalid release version');
  });

  it('updates the persisted version used by the production build', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'muskswap-release-version-'));
    temporaryDirectories.push(directory);
    const versionPath = path.join(directory, 'version.json');
    await writeFile(versionPath, '{"version":"v20260813.2"}\n', 'utf8');

    await expect(updateReleaseVersionFile(
      versionPath,
      new Date(2026, 7, 13, 12, 0, 0),
    )).resolves.toBe('v20260813.3');
    await expect(readFile(versionPath, 'utf8')).resolves.toBe(
      '{\n  "version": "v20260813.3"\n}\n',
    );
  });

  it('checks Telegram config before updating, then builds and distributes the versioned archive', async () => {
    const script = await readFile(path.resolve('scripts/package-build.ps1'), 'utf8');
    const configCheckIndex = script.indexOf('--check-config');
    const updateIndex = script.indexOf('& node $versionScriptPath');
    const buildIndex = script.indexOf('& pnpm run build');
    const moveIndex = script.indexOf('Move-Item -LiteralPath $temporaryArchivePath');
    const distributionIndex = script.lastIndexOf('$telegramDistributionScriptPath');

    expect(configCheckIndex).toBeGreaterThan(-1);
    expect(updateIndex).toBeGreaterThan(configCheckIndex);
    expect(updateIndex).toBeGreaterThan(-1);
    expect(buildIndex).toBeGreaterThan(updateIndex);
    expect(script).toContain('$archiveName = "视频-$releaseVersion.zip"');
    expect(script).toContain("$archive.GetEntry('version.json')");
    expect(script).toContain('Archive version mismatch');
    expect(distributionIndex).toBeGreaterThan(moveIndex);
    expect(script).toContain("'.telegram-release-state.json'");
  });
});
