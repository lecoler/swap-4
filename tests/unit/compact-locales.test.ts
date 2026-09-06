import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compactLocaleSource } from '../../scripts/build/compact-locales';
import { localeMessageKey } from '../../src/shared/i18n/message-key';
import { clearLoadedLocaleMessagesForTests, t } from '../../src/shared/i18n';
import { setLocaleMessages } from '../../src/shared/i18n/message-store';
import type { Locale, LocaleMessages } from '../../src/shared/i18n/types';

const directory = resolve('src/shared/i18n/locales');
const files = readdirSync(directory).filter((name) => name.endsWith('.ts'));

function readMessages(source: string): LocaleMessages {
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const context = { exports: {} as Record<string, LocaleMessages> };
  runInNewContext(output, context);
  return Object.values(context.exports)[0];
}

describe('production locale dictionaries', () => {
  beforeEach(() => {
    clearLoadedLocaleMessagesForTests();
    vi.stubEnv('PROD', true);
  });
  afterEach(() => {
    clearLoadedLocaleMessagesForTests();
    vi.unstubAllEnvs();
  });

  it.each(files)('preserves every translation and placeholder in %s through production lookup', (filename) => {
    const source = readFileSync(resolve(directory, filename), 'utf8');
    const original = readMessages(source);
    const compacted = readMessages(compactLocaleSource(source, filename));
    const locale = filename.slice(0, 5) as Locale;
    setLocaleMessages(locale, compacted);
    expect(Object.keys(compacted)).toHaveLength(Object.keys(original).length);
    for (const [key, message] of Object.entries(original)) {
      const params = Object.fromEntries([...message.matchAll(/\{\{(\w+)\}\}/g)].map((match) => [match[1], `value:${match[1]}`]));
      expect(t(key, params, locale), key).toBe(message.replace(/\{\{(\w+)\}\}/g, (_, name: string) => params[name]));
      expect(t(key, params, 'en-US'), key).toBe(key.replace(/\{\{(\w+)\}\}/g, (_, name: string) => params[name] ?? ''));
    }
  });

  it('checks key collisions across all independently loaded language groups', () => {
    const keys = new Map<string, string>();
    for (const filename of files) {
      compactLocaleSource(readFileSync(resolve(directory, filename), 'utf8'), filename, keys);
    }
    const key = 'A long translation key with {{value}}';
    keys.set(localeMessageKey(key), 'a different key');
    expect(() => compactLocaleSource(`export const messages: LocaleMessages = { "${key}": "翻译" };`, 'collision.ts', keys))
      .toThrow('Locale key collision');
  });

  it('keeps unknown text in English and supports late dictionaries, dynamic keys and language switching', () => {
    const key = 'Runtime-selected label {{count}}';
    const missing = 'A not-yet-translated runtime-selected label {{count}}';
    const source = `export const messages: LocaleMessages = { "${key}": "动态标签 {{count}}" };`;
    expect(t(key, { count: 2 }, 'zh-CN')).toBe('Runtime-selected label 2');
    setLocaleMessages('zh-CN', readMessages(compactLocaleSource(source, 'dynamic.ts')));
    expect(t(key, { count: 2 }, 'zh-CN')).toBe('动态标签 2');
    expect(t(missing, { count: 3 }, 'zh-CN')).toBe('A not-yet-translated runtime-selected label 3');
    expect(t(key, { count: 4 }, 'ja-JP')).toBe('Runtime-selected label 4');
    expect(t(key, { count: 5 }, 'zh-CN')).toBe('动态标签 5');
  });

  it('fails the build for unsupported dictionary expressions instead of shipping mismatched keys', () => {
    expect(() => compactLocaleSource('export const messages: LocaleMessages = { ...other };', 'spread.ts')).toThrow('literal locale');
    expect(() => compactLocaleSource('export const messages: LocaleMessages = loadMessages();', 'call.ts')).toThrow('literal locale');
  });
});
