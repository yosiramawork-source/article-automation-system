/**
 * Pipeline Factory
 * Assembles all repositories, adapters, modules, and runner
 */

import { DatabaseManager, createDatabase } from '../storage/database.js';
import { CandidateRepository } from '../storage/repositories/candidateRepo.js';
import { ResearchRepository } from '../storage/repositories/researchRepo.js';
import { ArticleRepository } from '../storage/repositories/articleRepo.js';
import { GateRepository } from '../storage/repositories/gateRepo.js';
import { JobRepository } from '../storage/repositories/jobRepo.js';
import { PublicationRepository } from '../storage/repositories/publicationRepo.js';
import { EventRepository } from '../storage/repositories/eventRepo.js';
import { CostRepository } from '../storage/repositories/costRepo.js';
import { MeasurementRepository } from '../storage/repositories/measurementRepo.js';

import { CandidateIntake } from '../modules/candidateIntake/index.js';
import { OpportunityRanking } from '../modules/ranking/index.js';
import { DiscoveryAdapter } from '../modules/adapters/discoveryAdapter.js';
import { ResearchSourceAdapter } from '../modules/adapters/sourceAdapter.js';
import { ResearchManager } from '../modules/research/index.js';
import { GeneratorAdapter } from '../modules/adapters/generatorAdapter.js';
import { ArticleWorkspace } from '../modules/articleWorkspace/index.js';
import { QualityRepairManager } from '../modules/qualityRepair/index.js';
import { JobCoordinator } from '../modules/jobCoordinator/index.js';
import { WordPressAdapter } from '../modules/adapters/wordpressAdapter.js';
import { PublicationManager } from '../modules/reconciliation/index.js';
import { AuditReporting } from '../modules/auditReporting/index.js';
import { MeasurementImporter } from '../modules/measurement/index.js';
import { PipelineRunner } from './runner.js';
import { QueueProcessor } from './queueProcessor.js';
import { loadConfig } from '../config/index.js';

export function createPipeline(options = {}) {
  const config = options.config || loadConfig(options.configOverrides || {});
  const db = options.db || createDatabase(config.storage);

  const candidateRepo = new CandidateRepository(db);
  const researchRepo = new ResearchRepository(db);
  const articleRepo = new ArticleRepository(db);
  const gateRepo = new GateRepository(db);
  const jobRepo = new JobRepository(db);
  const publicationRepo = new PublicationRepository(db);
  const eventRepo = new EventRepository(db);
  const costRepo = new CostRepository(db);
  const measurementRepo = new MeasurementRepository(db);

  const discoveryAdapter = options.discoveryAdapter || new DiscoveryAdapter(config.discovery || {});
  const sourceAdapter = options.sourceAdapter || new ResearchSourceAdapter(config.research || config.source || {});
  const generatorAdapter = options.generatorAdapter || new GeneratorAdapter(config.aiProvider || {});
  const wpAdapter = options.wpAdapter || new WordPressAdapter(config.wordpress || {});

  const candidateIntake = new CandidateIntake({ candidateRepo, eventRepo });
  const ranking = new OpportunityRanking({ candidateRepo, eventRepo });
  const researchManager = new ResearchManager({ researchRepo, candidateRepo, eventRepo, sourceAdapter });
  const articleWorkspace = new ArticleWorkspace({ articleRepo, candidateRepo, eventRepo, costRepo, generatorAdapter });
  const jobCoordinator = new JobCoordinator({ jobRepo, eventRepo, config: config.quotaLimits });
  const qualityManager = new QualityRepairManager({ gateRepo, articleRepo, researchRepo, candidateRepo, eventRepo, jobCoordinator });
  const publicationManager = options.publicationManager || new PublicationManager({
    publicationRepo,
    articleRepo,
    gateRepo,
    jobRepo,
    eventRepo,
    wpAdapter,
    jobCoordinator,
    defaultStatus: config.wordpress?.defaultStatus || 'draft',
  });
  const auditReporting = new AuditReporting({ eventRepo, costRepo, jobRepo, articleRepo, gateRepo, publicationRepo });
  const measurementImporter = new MeasurementImporter({ measurementRepo, eventRepo });

  const runner = new PipelineRunner({
    db,
    candidateRepo,
    researchRepo,
    articleRepo,
    gateRepo,
    jobRepo,
    publicationRepo,
    eventRepo,
    costRepo,
    candidateIntake,
    ranking,
    researchManager,
    articleWorkspace,
    qualityManager,
    jobCoordinator,
    publicationManager,
    auditReporting,
  });

  const queueProcessor = new QueueProcessor({
    candidateRepo,
    jobRepo,
    publicationRepo,
    ranking,
    runner,
    jobCoordinator,
    auditReporting,
    eventRepo,
  });

  return {
    config,
    db,
    repositories: {
      candidateRepo,
      researchRepo,
      articleRepo,
      gateRepo,
      jobRepo,
      publicationRepo,
      eventRepo,
      costRepo,
      measurementRepo,
    },
    adapters: {
      discoveryAdapter,
      sourceAdapter,
      generatorAdapter,
      wpAdapter,
    },
    modules: {
      candidateIntake,
      ranking,
      researchManager,
      articleWorkspace,
      qualityManager,
      jobCoordinator,
      publicationManager,
      auditReporting,
      measurementImporter,
    },
    runner,
    queueProcessor,
  };
}
