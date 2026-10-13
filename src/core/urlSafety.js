/**
 * URL Safety & SSRF Mitigation Transport Utility
 * Enforces safe scheme validation, private/loopback IP rejection,
 * DNS resolution verification, safe redirect following, and bounded response streaming.
 */

import { lookup } from 'node:dns/promises';
import { isIPv4, isIPv6 } from 'node:net';
import { ValidationError, SourceVerificationError, TimeoutError } from './errors.js';
import { redactSecrets } from './utils.js';

/**
 * Checks whether an IP string is within a private, loopback, link-local,
 * multicast, or reserved address block.
 */
export function isPrivateIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  let cleanIp = ip.trim().toLowerCase();

  // Strip IPv4-mapped IPv6 prefix (e.g. ::ffff:127.0.0.1)
  if (cleanIp.startsWith('::ffff:')) {
    cleanIp = cleanIp.slice(7);
  }

  if (isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map(Number);
    if (parts.length !== 4 || parts.some(isNaN)) return true;
    const [a, b, c, d] = parts;

    // 0.0.0.0/8 (Current network)
    if (a === 0) return true;
    // 10.0.0.0/8 (Private network)
    if (a === 10) return true;
    // 127.0.0.0/8 (Loopback)
    if (a === 127) return true;
    // 169.254.0.0/16 (Link-local / Cloud metadata, e.g. 169.254.169.254)
    if (a === 169 && b === 254) return true;
    // 172.16.0.0/12 (Private network: 172.16.0.0 - 172.31.255.255)
    if (a === 172 && b >= 16 && b <= 31) return true;
    // 192.168.0.0/16 (Private network)
    if (a === 192 && b === 168) return true;
    // 100.64.0.0/10 (Carrier-grade NAT)
    if (a === 100 && b >= 64 && b <= 127) return true;
    // 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 (Documentation / TEST-NET)
    if (a === 192 && b === 0 && c === 2) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    // 224.0.0.0/4 (Multicast) and 240.0.0.0/4 (Reserved)
    if (a >= 224) return true;
    return false;
  }

  if (isIPv6(cleanIp)) {
    // :: (Unspecified) or ::1 (Loopback)
    if (cleanIp === '::' || cleanIp === '::1') return true;
    // fc00::/7 (Unique Local Address - ULA)
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true;
    // fe80::/10 (Link-local)
    if (
      cleanIp.startsWith('fe8') ||
      cleanIp.startsWith('fe9') ||
      cleanIp.startsWith('fea') ||
      cleanIp.startsWith('feb')
    ) {
      return true;
    }
    // ff00::/8 (Multicast)
    if (cleanIp.startsWith('ff')) return true;
    return false;
  }

  return true; // Unknown address family treated as unsafe
}

/**
 * Validates a target URL against protocol restrictions, credentials,
 * hostname rules, and DNS-resolved private IP addresses.
 */
export async function validateUrlSafety(urlStr, { allowLocalhost = false } = {}) {
  if (!urlStr || typeof urlStr !== 'string') {
    throw new ValidationError('URL must be a non-empty string');
  }

  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch (err) {
    throw new ValidationError(`Malformed URL format: ${urlStr}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError(`Forbidden protocol "${parsed.protocol}": only http and https are allowed`);
  }

  if (parsed.username || parsed.password) {
    throw new ValidationError('Embedded user credentials in URL are prohibited');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new ValidationError('URL hostname cannot be empty');
  }

  // Localhost / private name checks
  const isLoopbackName =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal');

  if (!allowLocalhost && isLoopbackName) {
    throw new SourceVerificationError(`Access to local or private domain "${hostname}" is prohibited`);
  }

  // If literal IP address
  if (isIPv4(hostname) || isIPv6(hostname)) {
    if (!allowLocalhost && isPrivateIp(hostname)) {
      throw new SourceVerificationError(`Access to private IP address "${hostname}" is prohibited`);
    }
    return parsed;
  }

  // Resolve DNS to verify that the hostname does not map to private IPs
  if (!allowLocalhost) {
    let addresses;
    try {
      addresses = await lookup(hostname, { all: true });
    } catch (err) {
      throw new SourceVerificationError(`Failed to resolve hostname "${hostname}": ${err.message}`, {
        code: err.code || 'DNS_RESOLUTION_FAILED',
      });
    }

    if (!addresses || addresses.length === 0) {
      throw new SourceVerificationError(`DNS query for "${hostname}" returned no addresses`);
    }

    for (const entry of addresses) {
      if (isPrivateIp(entry.address)) {
        throw new SourceVerificationError(
          `Security violation: hostname "${hostname}" resolves to prohibited private IP address ${entry.address}`
        );
      }
    }
  }

  return parsed;
}

/**
 * Executes a secure HTTP GET request with manual redirect validation,
 * response size capping, Content-Type enforcement, and timeout control.
 */
export async function safeHttpFetch(targetUrl, options = {}) {
  const timeoutMs = Number(options.timeoutMs || 10000);
  const maxBytes = Number(options.maxBytes || 2 * 1024 * 1024); // 2MB default
  const maxRedirects = Number(options.maxRedirects || 3);
  const allowLocalhost = Boolean(options.allowLocalhost);
  const allowedContentTypes = options.allowedContentTypes || null;
  const headers = options.headers || {};

  let currentUrl = targetUrl;
  let redirectsCount = 0;

  while (true) {
    // 1. Validate safety of the URL before opening connection
    await validateUrlSafety(currentUrl, { allowLocalhost });

    let response;
    try {
      response = await fetch(currentUrl, {
        method: 'GET',
        headers,
        redirect: 'manual', // Never auto-follow redirects blindly
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        throw new TimeoutError(`Request to ${currentUrl} timed out after ${timeoutMs}ms`);
      }
      throw new SourceVerificationError(`Network transport error fetching ${currentUrl}: ${redactSecrets(err.message)}`);
    }

    // 2. Handle HTTP Redirects manually with destination validation
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new SourceVerificationError(`HTTP redirect ${response.status} missing Location header from ${currentUrl}`);
      }

      redirectsCount++;
      if (redirectsCount > maxRedirects) {
        throw new SourceVerificationError(`Maximum redirect limit (${maxRedirects}) exceeded`);
      }

      // Resolve relative redirect against current URL
      let nextUrl;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new SourceVerificationError(`Invalid redirect target location: "${location}"`);
      }

      // Loop to next iteration: validate nextUrl and fetch
      currentUrl = nextUrl;
      continue;
    }

    // 3. Validate non-redirect response
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        response,
        text: '',
        finalUrl: currentUrl,
      };
    }

    // Content-Type validation
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (allowedContentTypes && Array.isArray(allowedContentTypes)) {
      const matches = allowedContentTypes.some((t) => contentType.includes(t.toLowerCase()));
      if (!matches) {
        throw new SourceVerificationError(
          `Invalid Content-Type "${contentType}". Expected one of: ${allowedContentTypes.join(', ')}`
        );
      }
    }

    // Content-Length header check
    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredLength = Number(contentLengthHeader);
      if (!isNaN(declaredLength) && declaredLength > maxBytes) {
        throw new SourceVerificationError(
          `Payload Content-Length (${declaredLength} bytes) exceeded maximum allowed limit of ${maxBytes} bytes`
        );
      }
    }

    // 4. Stream response body and enforce byte size cap
    if (!response.body) {
      return {
        ok: true,
        status: response.status,
        response,
        text: '',
        finalUrl: currentUrl,
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let totalBytes = 0;
    let accumulatedText = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          reader.cancel('Payload size exceeded limit');
          throw new SourceVerificationError(
            `Payload stream exceeded maximum allowed limit of ${maxBytes} bytes`
          );
        }

        accumulatedText += decoder.decode(value, { stream: true });
      }
      accumulatedText += decoder.decode(); // Flush remainder
    } catch (err) {
      if (err instanceof SourceVerificationError) throw err;
      throw new SourceVerificationError(`Error streaming response body: ${err.message}`);
    }

    return {
      ok: true,
      status: response.status,
      response,
      text: accumulatedText,
      finalUrl: currentUrl,
    };
  }
}
