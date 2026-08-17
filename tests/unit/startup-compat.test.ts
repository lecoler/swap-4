import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkStartupCompatibility,
  extractClassicInlineScripts,
} from '../../scripts/lib/startup-compat.mjs';

const indexSource = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const viteConfigSource = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');

describe('startup compatibility gate', () => {
  it('keeps the production bootstrap parseable before runtime feature detection', () => {
    expect(checkStartupCompatibility(indexSource, viteConfigSource)).toEqual([]);
    expect(extractClassicInlineScripts(indexSource)).toHaveLength(1);
  });

  it('treats the one-minute threshold as a recoverable slow-loading state', () => {
    expect(indexSource).toContain(': 60000;');
    expect(indexSource).toContain('showStartupSlowLoading();');
    expect(indexSource).toContain('startupPendingResources');
    expect(indexSource).not.toContain("showStartupFailure('Application entry timeout')");
  });

  it.each([
    ['arrow function', 'var boot = () => true;'],
    ['default parameter', 'function boot(reason = "failed") {}'],
    ['optional chaining', 'window.bridge?.fail();'],
    ['trailing function-call comma', 'boot("failed",);'],
  ])('rejects %s in the classic startup script', (_name, source) => {
    const html = indexSource.replace(
      /<script>([\s\S]*?)<\/script>/,
      `<script>${source}</script>`,
    );

    expect(checkStartupCompatibility(html, viteConfigSource))
      .toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'startup-syntax' })]));
  });

  it('requires the documented production target', () => {
    const unsupportedTarget = viteConfigSource.replace(
      /(\bbuild\s*:\s*\{\s*target\s*:\s*["'])es2020/,
      '$1esnext',
    );

    expect(checkStartupCompatibility(indexSource, unsupportedTarget))
      .toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'build-target' })]));
  });

  it.each([
    [
      'development source transform',
      /(\besbuild\s*:\s*\{\s*target\s*:\s*["'])es2020/,
      'development-target',
    ],
    [
      'dependency prebundle',
      /(\besbuildOptions\s*:\s*\{\s*target\s*:\s*["'])es2020/,
      'dependency-target',
    ],
  ])('requires the documented %s target', (_name, pattern, rule) => {
    const unsupportedTarget = viteConfigSource.replace(pattern, '$1esnext');

    expect(checkStartupCompatibility(indexSource, unsupportedTarget))
      .toEqual(expect.arrayContaining([expect.objectContaining({ rule })]));
  });
});
