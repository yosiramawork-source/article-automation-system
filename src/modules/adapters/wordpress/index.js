/**
 * WordPress Adapter Facade (MOD-008 Boundary)
 * Interfaces with WordPress REST API or mock fixtures
 * References: CONTRACT-008, RULE-034, RULE-035, INV-012
 */

import { MockWordPressClient } from './mockWordPressClient.js';
import { WordPressRestClient } from './wordpressRestClient.js';

export class WordPressAdapter {
  constructor(options = {}) {
    this.mockMode = options.mockMode !== false;
    this.targetSiteRef = options.targetSiteRef || (this.mockMode ? 'wordpress_test_site' : 'wordpress_production_site');
    this.apiUrl = options.apiUrl || '';
    this.username = options.username || '';
    this.applicationPassword = options.applicationPassword || '';
    this.timeoutMs = Number(options.timeoutMs || 10000);

    this.mockClient = new MockWordPressClient({
      targetSiteRef: this.targetSiteRef,
    });

    this.restClient = new WordPressRestClient({
      targetSiteRef: this.targetSiteRef,
      apiUrl: this.apiUrl,
      username: this.username,
      applicationPassword: this.applicationPassword,
      timeoutMs: this.timeoutMs,
    });
  }

  // Backward compatibility getters/setters for test assertions and direct inspection
  get mockRemotePosts() {
    return this.mockClient.mockRemotePosts;
  }

  set mockRemotePosts(map) {
    this.mockClient.mockRemotePosts = map;
  }

  get simulatedError() {
    return this.mockClient.simulatedError;
  }

  set simulatedError(val) {
    this.mockClient.simulatedError = val;
  }

  get conclusiveAbsenceProven() {
    return this.mockClient.conclusiveAbsenceProven;
  }

  set conclusiveAbsenceProven(val) {
    this.mockClient.conclusiveAbsenceProven = val;
  }

  // Simulation controls for testing
  setSimulatedError(errorType) {
    this.mockClient.setSimulatedError(errorType);
  }

  clearSimulatedError() {
    this.mockClient.clearSimulatedError();
  }

  setConclusiveAbsence(proven = true) {
    this.mockClient.setConclusiveAbsence(proven);
  }

  // Get active client depending on mock mode
  get activeClient() {
    return this.mockMode ? this.mockClient : this.restClient;
  }

  async createPost(params) {
    return this.activeClient.createPost(params);
  }

  async queryPostByOperationKey(operationKey) {
    const evidence = await this.queryPostEvidence({ operationKey });
    return evidence.post;
  }

  async queryPostBySlug(slug) {
    const evidence = await this.queryPostEvidence({ slug });
    return evidence.post;
  }

  async queryPostEvidence(params) {
    return this.activeClient.queryPostEvidence(params);
  }
}
