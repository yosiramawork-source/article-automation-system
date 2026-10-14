#!/usr/bin/env node

/**
 * Mesin Artikel Otomatis V1 - Operator CLI Entry Point
 * Implements operator control commands per design.md section 16 and implementation_plan section 18
 */

import { createPipeline } from '../pipeline/factory.js';
import { loadConfig, validateConfig, getSafeConfigSummary } from '../config/index.js';
import { DiscoveryAdapter } from '../modules/adapters/discoveryAdapter.js';
import { safeJsonStringify } from '../core/utils.js';

const command = process.argv[2] || 'help';

async function main() {
  const config = loadConfig();

  switch (command) {
    case 'validate-config': {
      try {
        validateConfig(config);
        console.log('STATUS: Configuration valid.');
        console.log(safeJsonStringify(getSafeConfigSummary(config)));
      } catch (err) {
        console.error('ERROR: Configuration invalid:', err.message);
        process.exit(1);
      }
      break;
    }

    case 'discover-feed': {
      const feedUrl = process.argv[3];
      const category = process.argv[4] && !process.argv[4].startsWith('--') ? process.argv[4] : 'General';
      const shouldIngest = process.argv.includes('--ingest');
      if (!feedUrl) {
        console.error('Usage: node src/cli/index.js discover-feed <feed_url> [category] [--ingest]');
        process.exit(1);
      }
      const discoveryMode = config.discovery?.mockMode !== false ? 'MOCK' : 'LIVE';
      console.log(`Discovering topics from feed [MODE: ${discoveryMode}]: ${feedUrl} (Category: ${category})`);
      if (discoveryMode === 'MOCK') {
        console.log('NOTICE: Using mock fixture feed items (MOCK/FIXTURE). External web network was not contacted.');
      }
      const pipeline = createPipeline({ config });
      try {
        const discoveryAdapter = new DiscoveryAdapter({
          mockMode: config.discovery?.mockMode !== false,
          timeoutMs: config.discovery?.timeoutMs || 10000,
          allowLocalhost: config.isTest,
        });
        const candidates = await discoveryAdapter.discoverFromFeed(feedUrl, { category });
        console.log(`Discovered ${candidates.length} candidate topic(s):`);
        console.table(
          candidates.map((c) => ({
            Topic: c.topic,
            Category: c.category,
            Origin: c.discovery.origin,
            SourceUrl: c.discovery.source_url,
            PublishedAt: c.discovery.entry_published_at,
          }))
        );

        if (shouldIngest) {
          console.log('Ingesting discovered topics into pipeline candidate intake...');
          let ingestedCount = 0;
          let skippedCount = 0;
          for (const cand of candidates) {
            const intakeResult = pipeline.modules.candidateIntake.intake(cand);
            if (intakeResult.candidate_status === 'SKIPPED') {
              skippedCount++;
            } else {
              ingestedCount++;
            }
          }
          console.log(`Ingest complete: ${ingestedCount} new candidate(s) added, ${skippedCount} duplicate(s) skipped.`);
        }
      } catch (err) {
        console.error('Feed discovery error:', err.message);
        process.exit(1);
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'run-pipeline': {
      const topic = process.argv[3] || 'How to Choose the Best Home Air Quality Monitor';
      const category = process.argv[4] || 'Home Improvement';
      const mode = config.wordpress?.mockMode !== false && config.aiProvider?.mockMode !== false ? 'MOCK' : 'LIVE';
      console.log(`Starting pipeline run for topic: "${topic}" (Category: ${category}) [MODE: ${mode}]`);

      const isPublish = process.argv.includes('--publish');
      const futureArg = process.argv.find((a) => a.startsWith('--future='));
      const targetStatus = isPublish ? 'publish' : (futureArg ? 'future' : (config.wordpress?.defaultStatus || 'draft'));
      const targetDate = futureArg ? futureArg.split('=')[1] : null;

      const pipeline = createPipeline({ config });
      try {
        const result = await pipeline.runner.runPipelineForCandidate({
          topic,
          category,
          discovery: {
            origin: 'cli_manual',
            context: 'operator trigger',
            ...(config.research?.seedUrls?.length ? { source_urls: config.research.seedUrls } : {}),
          },
          opportunityInputs: { search_intent: 'high', competition: 'low', demand: 15 },
        }, {
          publicationOptions: {
            status: targetStatus,
            ...(targetDate ? { date: targetDate } : {}),
          },
        });

        console.log('PIPELINE RESULT STATUS:', result.status);
        console.log('EXECUTION ID:', result.executionId);
        console.log('EXECUTION MODE:', result.executionMode);

        if (result.articleVersion) {
          console.log(`Article Title: "${result.articleVersion.title}"`);
          console.log(`Article Version ID: ${result.articleVersion.article_version_id}`);
          console.log(`Content Fingerprint: ${result.articleVersion.content_fingerprint}`);
        }
        if (result.gateResult) {
          console.log(`Quality Gate Decision: ${result.gateResult.decision}`);
        }
        if (result.publicationRecord) {
          if (result.executionMode === 'MOCK') {
            console.log(`WordPress Post ID: ${result.publicationRecord.wordpress_post_id} (SIMULATED MOCK ID - not live on web)`);
          } else {
            console.log(`WordPress Post ID: ${result.publicationRecord.wordpress_post_id} (LIVE ID)`);
          }
          console.log(`Reconciliation Status: ${result.publicationRecord.reconciliation_status}`);
          console.log(`WordPress Status: ${result.publicationRecord.wordpress_status}`);
        }
      } catch (err) {
        console.error('Pipeline execution error:', err.message);
        process.exit(1);
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'job-status': {
      const pipeline = createPipeline({ config });
      try {
        const jobs = pipeline.repositories.jobRepo.findAll();
        console.log(`Total jobs in durable state: ${jobs.length}`);
        console.table(
          jobs.map((j) => ({
            ID: j.job_id,
            Type: j.job_type,
            Status: j.job_status,
            Stage: j.stage,
            Attempt: `${j.attempt_count}/${j.max_attempts}`,
            RetryCount: j.retry_count,
            DedupeKey: j.dedupe_key,
          }))
        );
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'gate-status': {
      const versionId = process.argv[3];
      const pipeline = createPipeline({ config });
      try {
        if (versionId) {
          const results = pipeline.repositories.gateRepo.findAllByVersionId(versionId);
          console.log(`Quality Gate evaluations for version ${versionId}:`);
          console.log(safeJsonStringify(results));
        } else {
          console.log('Specify version ID to inspect gate results: node src/cli/index.js gate-status <version_id>');
        }
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'publication-status': {
      const pipeline = createPipeline({ config });
      try {
        const allPubs = pipeline.db.prepare('SELECT * FROM publication_records ORDER BY created_at DESC').all();
        console.log(`Total publication records: ${allPubs.length}`);
        console.table(
          allPubs.map((p) => ({
            ID: p.publication_id,
            VersionID: p.article_version_id,
            ReqStatus: p.request_status,
            WPStatus: p.wordpress_status,
            ReconStatus: p.reconciliation_status,
            WPPostID: p.wordpress_post_id,
            ConfirmedAt: p.confirmed_at,
          }))
        );
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'report': {
      const pipeline = createPipeline({ config });
      try {
        const report = pipeline.modules.auditReporting.getOperationalReport();
        console.log('OPERATIONAL REPORT:');
        console.log(safeJsonStringify(report));
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'recover': {
      const pipeline = createPipeline({ config });
      try {
        console.log('Checking for deferred jobs or interrupted stale worker claims...');
        const resumed = pipeline.modules.jobCoordinator.recoverStaleOrDeferredJobs();
        console.log(`Recovered and re-queued ${resumed.length} job(s) for execution.`);
        if (resumed.length > 0) {
          console.table(
            resumed.map((j) => ({
              ID: j.job_id,
              Type: j.job_type,
              Stage: j.stage,
              Status: j.job_status,
              Attempt: `${j.attempt_count}/${j.max_attempts}`,
              LastReason: j.last_error?.message || 'Recovered',
            }))
          );
        }
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'process-queue': {
      const isPublish = process.argv.includes('--publish');
      const targetStatus = isPublish ? 'publish' : (config.wordpress?.defaultStatus || 'draft');
      const nonFlagArgs = process.argv.slice(3).filter((a) => !a.startsWith('--'));
      const rawLimit = nonFlagArgs[0] !== undefined ? nonFlagArgs[0] : 5;
      const pipeline = createPipeline({ config });
      try {
        console.log(`Starting batch queue processing (requested limit: ${rawLimit}, status: ${targetStatus})...`);
        const summary = await pipeline.queueProcessor.processQueue(rawLimit, {
          publicationOptions: { status: targetStatus },
        });
        console.log('BATCH QUEUE PROCESSING FINISHED:');
        console.table({
          Processed: summary.processed,
          Succeeded: summary.succeeded,
          Held: summary.held,
          Failed: summary.failed,
          Skipped: summary.skipped,
          Remaining: summary.remaining,
          StopReason: summary.stopReason,
        });
      } catch (err) {
        console.error('Batch queue error:', err.message);
        process.exit(1);
      } finally {
        pipeline.db.close();
      }
      break;
    }

    case 'help':
    default: {
      console.log(`
Mesin Artikel Otomatis V1 - Command Line Interface

Usage: node src/cli/index.js <command> [arguments]

Available commands:
  validate-config                          Validate current environment configuration
  discover-feed <url> [cat] [--ingest]     Discover topics from public RSS/Atom feed
  process-queue [limit] [--publish]        Process batch queue (default status: draft)
  run-pipeline [topic] [cat] [--publish]   Run single pipeline execution (default status: draft)
  job-status                               Inspect active and historical pipeline jobs
  gate-status <version_id>                 Inspect Quality Gate results for a version
  publication-status                       Inspect WordPress publications and reconciliation states
  report                                   Show operational report (jobs, costs, events)
  recover                                  Resume deferred or interrupted jobs
  help                                     Show this help message
      `.trim());
      break;
    }
  }
}

main().catch((err) => {
  console.error('Fatal CLI Error:', err);
  process.exit(1);
});
