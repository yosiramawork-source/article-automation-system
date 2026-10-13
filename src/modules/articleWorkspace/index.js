/**
 * MOD-004: Article Workspace & Versioning
 * References: CONTRACT-004, RULE-011 to RULE-018, ENTITY-003, ENTITY-004, INV-003, INV-008
 */

import { generateId, sha256 } from '../../core/utils.js';
import { ValidationError, GenerationError } from '../../core/errors.js';
import { EDITORIAL_STATUS } from '../../core/constants.js';

export class ArticleWorkspace {
  constructor({ articleRepo, candidateRepo, eventRepo, costRepo, generatorAdapter }) {
    this.articleRepo = articleRepo;
    this.candidateRepo = candidateRepo;
    this.eventRepo = eventRepo;
    this.costRepo = costRepo;
    this.generatorAdapter = generatorAdapter;
  }

  async createInitialDraft(candidateId, researchRecords = [], jobId = null) {
    const candidate = this.candidateRepo.findById(candidateId);
    if (!candidate) {
      throw new ValidationError(`Candidate not found: ${candidateId}`);
    }

    // Step 1: Find or create the Article identity (ENTITY-003)
    let article = this.articleRepo.findArticleByCandidateId(candidateId);
    if (!article) {
      article = this.articleRepo.createArticle({
        article_id: generateId('art'),
        candidate_id: candidateId,
        editorial_status: EDITORIAL_STATUS.DRAFT,
      });
    }

    // Step 2: Generate draft via adapter (RULE-016)
    let draftOutput;
    try {
      draftOutput = await this.generatorAdapter.generateDraft(candidate, researchRecords);
    } catch (err) {
      if (this.eventRepo) {
        this.eventRepo.logEvent({
          event_id: generateId('ev'),
          severity: 'ERROR',
          event_type: 'GENERATION_FAILED',
          stage: 'generation',
          outcome: 'FAILED',
          related_refs: { candidateId, articleId: article.article_id, jobId },
          safe_details: { error: err.message },
        });
      }
      throw err;
    }

    // Record cost if usage metadata is present (RULE-040)
    if (draftOutput.usage && this.costRepo) {
      this.costRepo.create({
        usage_cost_id: generateId('cost'),
        job_id: jobId,
        provider_ref: 'ai_generator',
        operation_type: 'article_generation',
        usage_amount: draftOutput.usage.completionTokens,
        cost_amount: draftOutput.usage.costAmount,
        currency: 'USD',
        value_kind: draftOutput.usage.valueKind || 'ACTUAL',
        source: 'generator_adapter',
      });
    }

    // Step 3: Create Version 1 snapshot (ENTITY-004)
    const versionId = generateId('av');
    const researchRefs = researchRecords.map((r) => r.research_id);
    const fingerprint = sha256(`${draftOutput.title.trim()}:${draftOutput.body.trim()}`);

    const version = this.articleRepo.createVersion({
      article_version_id: versionId,
      article_id: article.article_id,
      version_number: 1,
      title: draftOutput.title,
      slug: draftOutput.slug || candidate.dedupe_key,
      body: draftOutput.body,
      language: draftOutput.language || 'en',
      category: draftOutput.category || candidate.category,
      research_refs: researchRefs,
      content_fingerprint: fingerprint,
      change_summary: 'Initial draft from candidate research',
      material_change: true,
    });

    // Update editorial status to READY_FOR_GATE
    this.articleRepo.updateEditorialStatus(article.article_id, EDITORIAL_STATUS.READY_FOR_GATE);

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'ARTICLE_VERSION_CREATED',
        stage: 'generation',
        outcome: 'READY_FOR_GATE',
        related_refs: {
          candidateId,
          articleId: article.article_id,
          articleVersionId: version.article_version_id,
          jobId,
        },
        safe_details: {
          versionNumber: version.version_number,
          fingerprint: version.content_fingerprint,
        },
      });
    }

    return { article: this.articleRepo.findArticleById(article.article_id), version };
  }

  createRevisedVersion(articleId, { title, slug = null, body, changeSummary, researchRefs = [], materialChange = true }, jobId = null) {
    const article = this.articleRepo.findArticleById(articleId);
    if (!article) {
      throw new ValidationError(`Article not found: ${articleId}`);
    }

    const prevVersion = article.current_version_id
      ? this.articleRepo.findVersionById(article.current_version_id)
      : null;
    const candidate = this.candidateRepo.findById(article.candidate_id);

    const versionId = generateId('av');
    const fingerprint = sha256(`${title.trim()}:${body.trim()}`);
    const resolvedSlug = slug || prevVersion?.slug || candidate?.dedupe_key || 'article-post';
    const resolvedCategory = prevVersion?.category || candidate?.category || 'General';

    const version = this.articleRepo.createVersion({
      article_version_id: versionId,
      article_id: article.article_id,
      title,
      slug: resolvedSlug,
      body,
      language: prevVersion?.language || 'en',
      category: resolvedCategory,
      research_refs: researchRefs,
      content_fingerprint: fingerprint,
      change_summary: changeSummary || 'Repair revision',
      material_change: materialChange,
    });

    // Per RULE-017 / INV-008: Material change sets editorial status back to READY_FOR_GATE
    if (materialChange) {
      this.articleRepo.updateEditorialStatus(article.article_id, EDITORIAL_STATUS.READY_FOR_GATE);
    }

    if (this.eventRepo) {
      this.eventRepo.logEvent({
        event_id: generateId('ev'),
        severity: 'INFO',
        event_type: 'ARTICLE_REVISED',
        stage: 'repair',
        outcome: 'READY_FOR_GATE',
        related_refs: {
          articleId: article.article_id,
          articleVersionId: version.article_version_id,
          jobId,
        },
        safe_details: {
          versionNumber: version.version_number,
          changeSummary,
          materialChange,
        },
      });
    }

    return { article: this.articleRepo.findArticleById(article.article_id), version };
  }
}
