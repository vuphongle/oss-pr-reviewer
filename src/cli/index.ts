#!/usr/bin/env node

import { Command } from 'commander';
import { createRequire } from 'node:module';
import process from 'node:process';

import 'dotenv/config';
import type { ProviderSettings } from '../config/provider.js';
import { executeReview } from './commands/review.js';
import type { Severity } from '../types.js';

const severities: Severity[] = ['low', 'medium', 'high', 'critical'];

const program = new Command()
  .name('oss-pr-reviewer')
  .description(
    'AI-powered CLI for reviewing GitHub pull requests with structured Markdown reports.',
  )
  .version(createRequire(import.meta.url)('../../package.json').version);

program
  .command('review')
  .description('Fetch and review a GitHub pull request')
  .option('--since-head <sha>', 'limit review to PR files changed since a prior reviewed head SHA')
  .option('--dry-run', 'preview files and batches from GitHub without contacting a review provider')
  .option('--repo <owner/repository>', 'repository identifier; requires --pr')
  .option('--pr <number>', 'pull request number; requires --repo')
  .option('--url <url>', 'GitHub pull request URL')
  .option('--output <path>', 'write report to a file instead of only stdout')
  .option('--output-format <format>', 'report format (markdown, json)', 'markdown')
  .option('--provider <name>', 'review provider (openai, openai-compatible, anthropic)')
  .option(
    '--model <model-name>',
    'provider model ID (required for compatible and Anthropic endpoints)',
  )
  .option('--base-url <url>', 'compatible API root including any version prefix')
  .option('--auth-mode <mode>', 'compatible authentication (bearer, none)')
  .option(
    '--response-format <mode>',
    'model output (compatible: json-object, json-schema or prompt, Anthropic: json-schema or prompt)',
  )
  .option('--token-parameter <name>', 'compatible output cap (max_tokens, max_completion_tokens)')
  .option('--reasoning-effort <level>', 'compatible reasoning effort (omitted by default)')
  .option('--temperature <value>', 'compatible temperature (omit, 0)')
  .option('--max-completion-tokens <number>', 'output token cap per batch (default: 4096)')
  .option('--timeout-ms <number>', 'timeout per provider attempt in milliseconds (default: 60000)')
  .option('--max-retries <number>', 'temporary failure retries per batch, 0 to 10 (default: 2)')
  .option('--metrics', 'write provider execution metrics as JSON lines to stderr')
  .option('--batch-context', 'list eligible paths in other batches within the prompt budget')
  .option('--allow-partial', 'keep successful batches after recoverable provider failures')
  .option('--max-batches <number>', 'maximum total AI review batches (default: 20)', Number)
  .option('--min-severity <severity>', 'minimum finding severity (low, medium, high, critical)')
  .action(
    async (
      options: ProviderSettings & {
        dryRun?: boolean;
        batchContext?: boolean;
        allowPartial?: boolean;
        sinceHead?: string;
        repo?: string;
        pr?: string;
        url?: string;
        output?: string;
        outputFormat?: string;
        provider?: string;
        minSeverity?: string;
        maxBatches?: number;
      },
    ) => {
      if (
        options.minSeverity !== undefined &&
        !severities.includes(options.minSeverity as Severity)
      ) {
        throw new Error(
          `Unsupported severity '${options.minSeverity}'. Choose low, medium, high, or critical.`,
        );
      }
      const outputFormat = options.outputFormat ?? 'markdown';
      if (outputFormat !== 'markdown' && outputFormat !== 'json') {
        throw new Error(`Unsupported output format '${outputFormat}'. Choose markdown or json.`);
      }
      const { provider: providerName, ...reviewOptions } = options;
      const report = await executeReview({
        ...reviewOptions,
        providerName,
        minSeverity: options.minSeverity as Severity | undefined,
        outputFormat,
      });
      if (!options.output) process.stdout.write(report);
    },
  );

try {
  await program.parseAsync();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : 'Unexpected error'}\n`);
  process.exitCode = 1;
}
