/**
 * MOD-010: Audit, Usage & Reporting
 * References: ENTITY-008, ENTITY-009, RULE-040 to RULE-045, NFR-004, NFR-006, INV-013, INV-014
 */

import { generateId, redactSecrets } from '../../core/utils.js';
import { VALUE_KIND, JOB_STATUS } from '../../core/constants.js';

export class AuditReporting {
  constructor({ eventRepo, costRepo, jobRepo, articleRepo, gateRepo, publicationRepo }) {
    this.eventRepo = eventRepo;
    this.costRepo = costRepo;
    this.jobRepo = jobRepo;
    this.articleRepo = articleRepo;
    this.gateRepo = gateRepo;
    this.publicationRepo = publicationRepo;
  }

  recordUsage({ jobId = null, providerRef, operationType, usageAmount = null, costAmount = null, currency = 'USD', valueKind = VALUE_KIND.ACTUAL, source = 'adapter' }) {
    const costId = generateId('cost');
    return this.costRepo.create({
      usage_cost_id: costId,
      job_id: jobId,
      provider_ref: providerRef,
      operation_type: operationType,
      usage_amount: usageAmount,
      cost_amount: costAmount,
      currency,
      value_kind: valueKind,
      source,
    });
  }

  checkQuotaLimits({ maxDailyCost = null, maxMonthlyCost = null }) {
    if (maxDailyCost === null && maxMonthlyCost === null) {
      return { quotaExceeded: false, currentDailyCost: 0, reason: null };
    }

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const dailySummary = this.costRepo.getTotalCost(todayStart.toISOString());
    const totalDaily = dailySummary.reduce((sum, r) => sum + (r.total || 0), 0);

    if (maxDailyCost !== null && totalDaily >= maxDailyCost) {
      return {
        quotaExceeded: true,
        currentDailyCost: totalDaily,
        limit: maxDailyCost,
        reason: `Daily cost limit reached: $${totalDaily.toFixed(4)} >= $${maxDailyCost.toFixed(4)}`,
      };
    }

    return {
      quotaExceeded: false,
      currentDailyCost: totalDaily,
      reason: null,
    };
  }

  getOperationalReport() {
    const jobs = this.jobRepo.findAll();
    const jobStats = {
      total: jobs.length,
      pending: jobs.filter((j) => j.job_status === JOB_STATUS.PENDING).length,
      claimed: jobs.filter((j) => j.job_status === JOB_STATUS.CLAIMED).length,
      running: jobs.filter((j) => j.job_status === JOB_STATUS.RUNNING).length,
      deferred: jobs.filter((j) => j.job_status === JOB_STATUS.DEFERRED).length,
      succeeded: jobs.filter((j) => j.job_status === JOB_STATUS.SUCCEEDED).length,
      failed: jobs.filter((j) => j.job_status === JOB_STATUS.FAILED).length,
      hold: jobs.filter((j) => j.job_status === JOB_STATUS.HOLD).length,
    };

    const costSummary = this.costRepo.getTotalCost();
    const recentEvents = this.eventRepo.findAll(20);

    return {
      generatedAt: new Date().toISOString(),
      jobStats,
      costSummary,
      recentEvents: recentEvents.map((e) => redactSecrets(e)),
    };
  }
}
