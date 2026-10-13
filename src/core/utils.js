/**
 * Utilities: ID generation, hashing, secret redaction, serialization
 * Aligned with INV-001, INV-002, INV-014, and NFR-006
 */

import { createHash, randomUUID } from 'node:crypto';

export function generateId(prefix = 'id') {
  const uuid = randomUUID().replace(/-/g, '').slice(0, 16);
  return `${prefix}_${uuid}`;
}

export function sha256(content) {
  if (typeof content !== 'string') {
    content = JSON.stringify(content);
  }
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function normalizeTopic(topic) {
  if (!topic || typeof topic !== 'string') return '';
  return topic
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

const SENSITIVE_KEY_REGEX = /token|secret|password|key|auth|bearer|credential/i;

export function redactSecrets(data, depth = 0) {
  if (depth > 10) return '[MAX_DEPTH]';
  if (data === null || data === undefined) return data;

  if (typeof data === 'string') {
    // Redact Bearer tokens or high-entropy patterns in strings
    return data
      .replace(/(Bearer\s+)[A-Za-z0-9_\-\.]{8,}/gi, '$1[REDACTED]')
      .replace(/(password|secret|api_key|apikey)=([^\s&]+)/gi, '$1=[REDACTED]');
  }

  if (Array.isArray(data)) {
    return data.map((item) => redactSecrets(item, depth + 1));
  }

  if (typeof data === 'object') {
    const redacted = {};
    for (const [key, value] of Object.entries(data)) {
      if (SENSITIVE_KEY_REGEX.test(key) && typeof value === 'string') {
        redacted[key] = '[REDACTED]';
      } else {
        redacted[key] = redactSecrets(value, depth + 1);
      }
    }
    return redacted;
  }

  return data;
}

export function safeJsonStringify(data) {
  return JSON.stringify(redactSecrets(data));
}
