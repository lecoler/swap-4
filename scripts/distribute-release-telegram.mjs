import path from 'node:path';
import process from 'node:process';
import {
  buildTelegramReleaseCaption,
  collectGitReleaseContext,
  readTelegramReleaseState,
  resolveTelegramReleaseConfig,
  sendTelegramReleaseDocument,
  writeTelegramReleaseState,
} from './lib/telegram-release.mjs';

function parseArguments(argv) {
  const result = { checkConfig: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--check-config') {
      result.checkConfig = true;
      continue;
    }
    if (!['--archive', '--version', '--state'].includes(argument)) {
      throw new Error(`Unknown Telegram distribution argument: ${argument}`);
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${argument}.`);
    result[argument.slice(2)] = value;
    index += 1;
  }
  return result;
}

try {
  const options = parseArguments(process.argv.slice(2));
  const config = resolveTelegramReleaseConfig(process.env);
  if (options.checkConfig) {
    process.stdout.write('Telegram release configuration is valid.\n');
  } else {
    if (!options.archive || !options.version || !options.state) {
      throw new Error('Telegram distribution requires --archive, --version and --state.');
    }
    if (!path.basename(options.archive).includes(options.version)) {
      throw new Error('Telegram archive filename does not match the release version.');
    }
    const statePath = path.resolve(options.state);
    const previousState = await readTelegramReleaseState(statePath);
    const gitContext = await collectGitReleaseContext({
      cwd: process.cwd(),
      previousCommit: previousState?.lastSuccessfulCommit,
    });
    const captionResult = buildTelegramReleaseCaption({
      commits: gitContext.commits,
      firstDistribution: gitContext.firstDistribution,
      version: options.version,
    });
    const sendResult = await sendTelegramReleaseDocument({
      archivePath: options.archive,
      caption: captionResult.caption,
      config,
    });

    try {
      await writeTelegramReleaseState(statePath, {
        lastSuccessfulCommit: gitContext.currentCommit,
        lastSuccessfulMessageId: sendResult.messageId,
        lastSuccessfulVersion: options.version,
        sentAt: new Date().toISOString(),
      });
    } catch {
      throw new Error('Telegram package was sent, but the release checkpoint could not be saved.');
    }

    const truncatedNote = captionResult.truncated
      ? ` Caption included ${captionResult.displayedCommitCount}/${gitContext.commits.length} commits.`
      : '';
    process.stdout.write(
      `Telegram package sent: ${options.version}, message ${sendResult.messageId}, `
      + `${gitContext.commits.length} Git commits.${truncatedNote}\n`,
    );
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Telegram release distribution failed: ${message}\n`);
  process.exitCode = 1;
}
