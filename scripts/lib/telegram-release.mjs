import { execFile } from 'node:child_process';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const TELEGRAM_DOCUMENT_LIMIT_BYTES = 50_000_000;
export const TELEGRAM_CAPTION_LIMIT = 1024;
export const FIRST_DISTRIBUTION_COMMIT_LIMIT = 20;

const RELEASE_VERSION_PATTERN = /^v\d{8}\.[1-9]\d*$/;
const FULL_COMMIT_PATTERN = /^[0-9a-f]{40}$/i;
const BOT_TOKEN_PATTERN = /^\d+:[A-Za-z0-9_-]{20,}$/;
const CHANNEL_ID_PATTERN = /^(?:-?\d+|@[A-Za-z][A-Za-z0-9_]{4,31})$/;
const DOCUMENTATION_COMMIT_SUBJECT_PATTERN = /^(?:docs?|文档)(?:\([^()\r\n]+\))?!?(?:\s*[:：]\s*|\s+|$)/iu;

function characterLength(value) {
  return Array.from(value).length;
}

function sliceCharacters(value, maximumLength) {
  return Array.from(value).slice(0, maximumLength).join('');
}

function requireReleaseVersion(version) {
  if (typeof version !== 'string' || !RELEASE_VERSION_PATTERN.test(version)) {
    throw new Error('Release version must use the vyyyyMMdd.N format.');
  }
  return version;
}

function sanitizeCommitSubject(subject) {
  const withoutControlCharacters = Array.from(String(subject), (character) => {
    const codePoint = character.codePointAt(0);
    return codePoint <= 31 || codePoint === 127 ? ' ' : character;
  }).join('');
  const normalized = withoutControlCharacters
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return '(no commit description)';
  if (characterLength(normalized) <= 240) return normalized;
  return `${sliceCharacters(normalized, 239)}…`;
}

function normalizeCommit(commit) {
  if (!commit || typeof commit !== 'object' || !FULL_COMMIT_PATTERN.test(commit.hash)) {
    throw new Error('Git commit data is invalid.');
  }
  return {
    hash: commit.hash.toLowerCase(),
    subject: sanitizeCommitSubject(commit.subject),
  };
}

function isDocumentationCommit(commit) {
  return DOCUMENTATION_COMMIT_SUBJECT_PATTERN.test(commit.subject);
}

function normalizeReleaseCommits(commits) {
  return commits.map(normalizeCommit).filter((commit) => !isDocumentationCommit(commit));
}

function validateTelegramReleaseConfig(botToken, channelId) {
  if (!BOT_TOKEN_PATTERN.test(botToken)) {
    throw new Error('TELEGRAM_BOT_TOKEN is missing or invalid in .env.development.');
  }
  if (!CHANNEL_ID_PATTERN.test(channelId)) {
    throw new Error('TELEGRAM_CHANNEL_ID must be a numeric chat ID or an @channel username.');
  }
  return { botToken, channelId };
}

export function resolveTelegramReleaseConfig(environment) {
  const botToken = typeof environment?.TELEGRAM_BOT_TOKEN === 'string'
    ? environment.TELEGRAM_BOT_TOKEN.trim()
    : '';
  const channelId = typeof environment?.TELEGRAM_CHANNEL_ID === 'string'
    ? environment.TELEGRAM_CHANNEL_ID.trim()
    : '';
  return validateTelegramReleaseConfig(botToken, channelId);
}

export function buildTelegramReleaseCaption(input) {
  const version = requireReleaseVersion(input?.version);
  const commits = Array.isArray(input?.commits) ? normalizeReleaseCommits(input.commits) : [];
  const firstDistribution = input?.firstDistribution === true;
  const heading = firstDistribution
    ? `首次 Telegram 分发，最近 ${commits.length} 条 Git 提交：`
    : `更新内容（${commits.length} 条 Git 提交）：`;
  const baseLines = [`视频 ${version}`, '', heading];

  if (commits.length === 0) {
    const caption = [...baseLines, '• 本次暂无需要展示的功能更新'].join('\n');
    return { caption, displayedCommitCount: 0, truncated: false };
  }

  const commitLines = commits.map((commit) => `• ${commit.hash.slice(0, 8)} ${commit.subject}`);
  const fullCaption = [...baseLines, ...commitLines].join('\n');
  if (characterLength(fullCaption) <= TELEGRAM_CAPTION_LIMIT) {
    return { caption: fullCaption, displayedCommitCount: commits.length, truncated: false };
  }

  const visibleLines = [...baseLines];
  let displayedCommitCount = 0;
  for (let index = 0; index < commitLines.length; index += 1) {
    const remainingCount = commits.length - (index + 1);
    const notice = remainingCount > 0
      ? `… 另有 ${remainingCount} 条提交因 Telegram caption 上限未显示`
      : '';
    const candidate = [...visibleLines, commitLines[index], ...(notice ? [notice] : [])].join('\n');
    if (characterLength(candidate) > TELEGRAM_CAPTION_LIMIT) break;
    visibleLines.push(commitLines[index]);
    displayedCommitCount += 1;
  }

  const hiddenCount = commits.length - displayedCommitCount;
  const notice = `… 另有 ${hiddenCount} 条提交因 Telegram caption 上限未显示`;
  let caption = [...visibleLines, notice].join('\n');
  if (characterLength(caption) > TELEGRAM_CAPTION_LIMIT) {
    caption = `${sliceCharacters(caption, TELEGRAM_CAPTION_LIMIT - 1)}…`;
  }
  return { caption, displayedCommitCount, truncated: true };
}

export function parseTelegramReleaseState(source) {
  let payload;
  try {
    payload = JSON.parse(source);
  } catch {
    throw new Error('Telegram release state is not valid JSON.');
  }
  if (
    !payload
    || typeof payload !== 'object'
    || Array.isArray(payload)
    || payload.schemaVersion !== 1
    || !FULL_COMMIT_PATTERN.test(payload.lastSuccessfulCommit)
    || !RELEASE_VERSION_PATTERN.test(payload.lastSuccessfulVersion)
    || !Number.isSafeInteger(payload.lastSuccessfulMessageId)
    || payload.lastSuccessfulMessageId <= 0
    || typeof payload.sentAt !== 'string'
    || Number.isNaN(Date.parse(payload.sentAt))
  ) {
    throw new Error('Telegram release state has an invalid schema.');
  }
  return {
    schemaVersion: 1,
    lastSuccessfulCommit: payload.lastSuccessfulCommit.toLowerCase(),
    lastSuccessfulVersion: payload.lastSuccessfulVersion,
    lastSuccessfulMessageId: payload.lastSuccessfulMessageId,
    sentAt: payload.sentAt,
  };
}

export async function readTelegramReleaseState(statePath) {
  try {
    return parseTelegramReleaseState(await readFile(statePath, 'utf8'));
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function writeTelegramReleaseState(statePath, state) {
  const normalized = parseTelegramReleaseState(JSON.stringify({
    schemaVersion: 1,
    lastSuccessfulCommit: state.lastSuccessfulCommit,
    lastSuccessfulVersion: state.lastSuccessfulVersion,
    lastSuccessfulMessageId: state.lastSuccessfulMessageId,
    sentAt: state.sentAt,
  }));
  const temporaryPath = `${statePath}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(normalized, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    await rename(temporaryPath, statePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function defaultGitRunner(args, cwd) {
  try {
    const result = await execFileAsync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    return { exitCode: 0, stdout: result.stdout };
  } catch (error) {
    const exitCode = Number(error?.code);
    if (Number.isInteger(exitCode)) {
      return { exitCode, stdout: typeof error.stdout === 'string' ? error.stdout : '' };
    }
    throw new Error('Unable to read Git release history.', { cause: error });
  }
}

function parseGitLog(source) {
  if (!source.trim()) return [];
  return source.trim().split(/\r?\n/).map((line) => {
    const separatorIndex = line.indexOf('\t');
    if (separatorIndex <= 0) throw new Error('Git log output is invalid.');
    return normalizeCommit({
      hash: line.slice(0, separatorIndex),
      subject: line.slice(separatorIndex + 1),
    });
  }).filter((commit) => !isDocumentationCommit(commit));
}

export async function collectGitReleaseContext(input) {
  const cwd = path.resolve(input?.cwd ?? process.cwd());
  const previousCommit = input?.previousCommit;
  const gitRunner = input?.gitRunner ?? defaultGitRunner;
  if (previousCommit !== undefined && !FULL_COMMIT_PATTERN.test(previousCommit)) {
    throw new Error('The previous Telegram release commit is invalid.');
  }

  const headResult = await gitRunner(['rev-parse', 'HEAD'], cwd);
  const currentCommit = headResult.stdout.trim();
  if (headResult.exitCode !== 0 || !FULL_COMMIT_PATTERN.test(currentCommit)) {
    throw new Error('Unable to resolve the current Git commit.');
  }

  if (previousCommit) {
    const ancestorResult = await gitRunner(
      ['merge-base', '--is-ancestor', previousCommit, currentCommit],
      cwd,
    );
    if (ancestorResult.exitCode !== 0) {
      throw new Error('The previous Telegram release commit is no longer an ancestor of HEAD.');
    }
    const logResult = await gitRunner([
      'log',
      '--format=%H%x09%s',
      `${previousCommit}..${currentCommit}`,
    ], cwd);
    if (logResult.exitCode !== 0) throw new Error('Unable to read incremental Git release history.');
    return {
      commits: parseGitLog(logResult.stdout),
      currentCommit: currentCommit.toLowerCase(),
      firstDistribution: false,
    };
  }

  const logResult = await gitRunner([
    'log',
    `--max-count=${FIRST_DISTRIBUTION_COMMIT_LIMIT}`,
    '--format=%H%x09%s',
    currentCommit,
  ], cwd);
  if (logResult.exitCode !== 0) throw new Error('Unable to read the initial Git release history.');
  return {
    commits: parseGitLog(logResult.stdout),
    currentCommit: currentCommit.toLowerCase(),
    firstDistribution: true,
  };
}

function resolveTelegramError(payload, responseStatus) {
  const errorCode = Number.isInteger(payload?.error_code) ? payload.error_code : responseStatus;
  const description = typeof payload?.description === 'string'
    ? sanitizeCommitSubject(payload.description)
    : 'request rejected';
  const retryAfter = Number.isSafeInteger(payload?.parameters?.retry_after)
    ? ` Retry after ${payload.parameters.retry_after} seconds.`
    : '';
  return `Telegram rejected the package upload (${errorCode}: ${description}).${retryAfter}`;
}

export async function sendTelegramReleaseDocument(input) {
  const config = validateTelegramReleaseConfig(
    typeof input?.config?.botToken === 'string' ? input.config.botToken.trim() : '',
    typeof input?.config?.channelId === 'string' ? input.config.channelId.trim() : '',
  );
  const archivePath = path.resolve(input?.archivePath ?? '');
  const caption = typeof input?.caption === 'string' ? input.caption : '';
  const fetcher = input?.fetcher ?? globalThis.fetch;
  const timeoutMs = input?.timeoutMs ?? 300_000;
  if (path.extname(archivePath).toLowerCase() !== '.zip') {
    throw new Error('Telegram release archive must be a ZIP file.');
  }
  if (!caption || characterLength(caption) > TELEGRAM_CAPTION_LIMIT) {
    throw new Error('Telegram release caption must contain at most 1024 characters.');
  }
  if (typeof fetcher !== 'function') throw new Error('Fetch is unavailable for Telegram upload.');

  const archiveInfo = await stat(archivePath);
  if (!archiveInfo.isFile() || archiveInfo.size <= 0) {
    throw new Error('Telegram release archive is empty or unavailable.');
  }
  if (archiveInfo.size > TELEGRAM_DOCUMENT_LIMIT_BYTES) {
    throw new Error('Telegram release archive exceeds the 50 MB Bot API limit.');
  }

  const form = new FormData();
  form.set('chat_id', config.channelId);
  form.set('caption', caption);
  form.set('document', new Blob([await readFile(archivePath)], {
    type: 'application/zip',
  }), path.basename(archivePath));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetcher(
      `https://api.telegram.org/bot${config.botToken}/sendDocument`,
      { body: form, method: 'POST', signal: controller.signal },
    );
  } catch {
    if (controller.signal.aborted) throw new Error('Telegram package upload timed out.');
    throw new Error('Telegram package upload request failed.');
  } finally {
    clearTimeout(timeout);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Telegram returned an invalid response (${response.status}).`);
  }
  if (!response.ok || payload?.ok !== true) {
    throw new Error(resolveTelegramError(payload, response.status));
  }
  const messageId = payload?.result?.message_id;
  if (!Number.isSafeInteger(messageId) || messageId <= 0) {
    throw new Error('Telegram upload succeeded without a valid message ID.');
  }
  return { messageId };
}
