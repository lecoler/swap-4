import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildTelegramReleaseCaption,
  collectGitReleaseContext,
  parseTelegramReleaseState,
  readTelegramReleaseState,
  resolveTelegramReleaseConfig,
  sendTelegramReleaseDocument,
  TELEGRAM_CAPTION_LIMIT,
  TELEGRAM_DOCUMENT_LIMIT_BYTES,
  writeTelegramReleaseState,
} from '../../scripts/lib/telegram-release.mjs';

const temporaryDirectories = [];
const botToken = '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdef123456';

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => (
    rm(directory, { force: true, recursive: true })
  )));
});

async function createTemporaryDirectory() {
  const directory = await mkdtemp(path.join(tmpdir(), 'muskswap-telegram-release-'));
  temporaryDirectories.push(directory);
  return directory;
}

describe('Telegram release distribution', () => {
  it('validates Bot API credentials without exposing them', () => {
    expect(resolveTelegramReleaseConfig({
      TELEGRAM_BOT_TOKEN: botToken,
      TELEGRAM_CHANNEL_ID: '@MuskSwapReleases',
    })).toEqual({ botToken, channelId: '@MuskSwapReleases' });
    expect(resolveTelegramReleaseConfig({
      TELEGRAM_BOT_TOKEN: botToken,
      TELEGRAM_CHANNEL_ID: '-1001234567890',
    }).channelId).toBe('-1001234567890');
    expect(() => resolveTelegramReleaseConfig({
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_CHANNEL_ID: '@MuskSwapReleases',
    })).toThrow('TELEGRAM_BOT_TOKEN');
    expect(() => resolveTelegramReleaseConfig({
      TELEGRAM_BOT_TOKEN: botToken,
      TELEGRAM_CHANNEL_ID: 'invalid channel',
    })).toThrow('TELEGRAM_CHANNEL_ID');
  });

  it('builds a plain-text caption from Git subjects and respects Telegram limits', () => {
    const commits = Array.from({ length: 30 }, (_, index) => ({
      hash: `${String(index).padStart(40, 'a')}`.slice(-40),
      subject: `提交 ${index + 1} ${'更新内容'.repeat(20)}`,
    }));
    commits[0].hash = '0123456789abcdef0123456789abcdef01234567';

    const result = buildTelegramReleaseCaption({
      commits,
      firstDistribution: false,
      version: 'v20260813.2',
    });

    expect(result.caption).toContain('视频 v20260813.2');
    expect(result.caption).toContain('01234567');
    expect(result.caption).toContain('Telegram caption 上限');
    expect(Array.from(result.caption).length).toBeLessThanOrEqual(TELEGRAM_CAPTION_LIMIT);
    expect(result.truncated).toBe(true);
    expect(result.displayedCommitCount).toBeLessThan(commits.length);
  });

  it('filters documentation commit types from the release caption', () => {
    const result = buildTelegramReleaseCaption({
      commits: [
        { hash: '1111111111111111111111111111111111111111', subject: 'docs: update release guide' },
        { hash: '2222222222222222222222222222222222222222', subject: 'doc(release)!: rewrite packaging notes' },
        { hash: '3333333333333333333333333333333333333333', subject: '文档：整理历史计划' },
        { hash: '4444444444444444444444444444444444444444', subject: 'feat: add release filter' },
        { hash: '5555555555555555555555555555555555555555', subject: 'fix: keep docs links working' },
      ],
      firstDistribution: false,
      version: 'v20260817.1',
    });

    expect(result.caption).toContain('更新内容（2 条 Git 提交）');
    expect(result.caption).toContain('feat: add release filter');
    expect(result.caption).toContain('fix: keep docs links working');
    expect(result.caption).not.toContain('update release guide');
    expect(result.caption).not.toContain('rewrite packaging notes');
    expect(result.caption).not.toContain('整理历史计划');
    expect(result.displayedCommitCount).toBe(2);
  });

  it('uses a neutral caption when all collected commits are documentation updates', () => {
    const result = buildTelegramReleaseCaption({
      commits: [
        { hash: '1111111111111111111111111111111111111111', subject: 'docs: update release guide' },
      ],
      firstDistribution: false,
      version: 'v20260817.1',
    });

    expect(result.caption).toContain('更新内容（0 条 Git 提交）');
    expect(result.caption).toContain('本次暂无需要展示的功能更新');
    expect(result.caption).not.toContain('update release guide');
    expect(result.displayedCommitCount).toBe(0);
  });

  it('collects commits after the last successful Telegram release with the newest first', async () => {
    const previousCommit = '1111111111111111111111111111111111111111';
    const currentCommit = '4444444444444444444444444444444444444444';
    const newestReleaseCommit = '3333333333333333333333333333333333333333';
    const gitRunner = vi.fn()
      .mockResolvedValueOnce({ exitCode: 0, stdout: `${currentCommit}\n` })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '' })
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: [
          `${currentCommit}\tdocs: newest documentation change`,
          `${newestReleaseCommit}\tfix: second change`,
          'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\t文档：整理旧说明',
          '2222222222222222222222222222222222222222\tfeat: first change',
        ].join('\n'),
      });

    const result = await collectGitReleaseContext({
      cwd: 'D:\\items\\swap-4',
      gitRunner,
      previousCommit,
    });

    expect(result).toEqual({
      commits: [
        { hash: newestReleaseCommit, subject: 'fix: second change' },
        { hash: '2222222222222222222222222222222222222222', subject: 'feat: first change' },
      ],
      currentCommit,
      firstDistribution: false,
    });
    expect(gitRunner).toHaveBeenNthCalledWith(2, [
      'merge-base', '--is-ancestor', previousCommit, currentCommit,
    ], path.resolve('D:\\items\\swap-4'));
    expect(gitRunner).toHaveBeenNthCalledWith(3, [
      'log', '--format=%H%x09%s', `${previousCommit}..${currentCommit}`,
    ], path.resolve('D:\\items\\swap-4'));
  });

  it('keeps the newest commit first when establishing the initial release baseline', async () => {
    const currentCommit = '4444444444444444444444444444444444444444';
    const previousCommit = '3333333333333333333333333333333333333333';
    const gitRunner = vi.fn()
      .mockResolvedValueOnce({ exitCode: 0, stdout: `${currentCommit}\n` })
      .mockResolvedValueOnce({
        exitCode: 0,
        stdout: [
          `${currentCommit}\tfix: newest change`,
          `${previousCommit}\tfeat: older change`,
        ].join('\n'),
      });

    const result = await collectGitReleaseContext({ gitRunner });

    expect(result.commits).toEqual([
      { hash: currentCommit, subject: 'fix: newest change' },
      { hash: previousCommit, subject: 'feat: older change' },
    ]);
    expect(result.firstDistribution).toBe(true);
    expect(gitRunner).toHaveBeenNthCalledWith(2, [
      'log', '--max-count=20', '--format=%H%x09%s', currentCommit,
    ], path.resolve(process.cwd()));
  });

  it('rejects a checkpoint that is no longer an ancestor of HEAD', async () => {
    const previousCommit = '1111111111111111111111111111111111111111';
    const currentCommit = '2222222222222222222222222222222222222222';
    const gitRunner = vi.fn()
      .mockResolvedValueOnce({ exitCode: 0, stdout: currentCommit })
      .mockResolvedValueOnce({ exitCode: 1, stdout: '' });

    await expect(collectGitReleaseContext({ gitRunner, previousCommit }))
      .rejects.toThrow('no longer an ancestor');
  });

  it('persists only a non-secret checkpoint after successful delivery', async () => {
    const directory = await createTemporaryDirectory();
    const statePath = path.join(directory, '.telegram-release-state.json');
    const state = {
      lastSuccessfulCommit: '1234567890abcdef1234567890abcdef12345678',
      lastSuccessfulMessageId: 77,
      lastSuccessfulVersion: 'v20260813.2',
      sentAt: '2026-08-13T09:00:00.000Z',
    };

    await writeTelegramReleaseState(statePath, state);
    await expect(readTelegramReleaseState(statePath)).resolves.toEqual({
      schemaVersion: 1,
      ...state,
    });
    const source = await readFile(statePath, 'utf8');
    expect(source).not.toContain(botToken);
    expect(source).not.toContain('TELEGRAM_CHANNEL_ID');
    expect(() => parseTelegramReleaseState('{"schemaVersion":1}')).toThrow('invalid schema');
  });

  it('uploads the ZIP with sendDocument multipart fields', async () => {
    const directory = await createTemporaryDirectory();
    const archivePath = path.join(directory, '视频-v20260813.2.zip');
    await writeFile(archivePath, 'zip-content', 'utf8');
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      result: { message_id: 88 },
    }), { headers: { 'Content-Type': 'application/json' }, status: 200 }));

    await expect(sendTelegramReleaseDocument({
      archivePath,
      caption: '视频 v20260813.2\n\n更新内容：\n• abc12345 fix',
      config: { botToken, channelId: '@MuskSwapReleases' },
      fetcher,
    })).resolves.toEqual({ messageId: 88 });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, request] = fetcher.mock.calls[0];
    expect(url).toBe(`https://api.telegram.org/bot${botToken}/sendDocument`);
    expect(request.method).toBe('POST');
    expect(request.body.get('chat_id')).toBe('@MuskSwapReleases');
    expect(request.body.get('caption')).toContain('v20260813.2');
    expect(request.body.get('document').name).toBe('视频-v20260813.2.zip');
  });

  it('rejects oversized archives before making a network request', async () => {
    const directory = await createTemporaryDirectory();
    const archivePath = path.join(directory, 'oversized.zip');
    await writeFile(archivePath, 'x', 'utf8');
    await truncate(archivePath, TELEGRAM_DOCUMENT_LIMIT_BYTES + 1);
    const fetcher = vi.fn();

    await expect(sendTelegramReleaseDocument({
      archivePath,
      caption: '视频 v20260813.2',
      config: { botToken, channelId: '@MuskSwapReleases' },
      fetcher,
    })).rejects.toThrow('50 MB');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reports Bot API failures without including the token in the error', async () => {
    const directory = await createTemporaryDirectory();
    const archivePath = path.join(directory, 'failed.zip');
    await writeFile(archivePath, 'zip-content', 'utf8');
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      description: 'Bad Request: chat not found',
      error_code: 400,
      ok: false,
    }), { headers: { 'Content-Type': 'application/json' }, status: 400 }));

    let message = '';
    try {
      await sendTelegramReleaseDocument({
        archivePath,
        caption: '视频 v20260813.2',
        config: { botToken, channelId: '@MuskSwapReleases' },
        fetcher,
      });
    } catch (error) {
      message = error.message;
    }
    expect(message).toContain('chat not found');
    expect(message).not.toContain(botToken);
  });
});
