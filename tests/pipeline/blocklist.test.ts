import { describe, expect, it } from 'vitest';
import { isBlockedDomain } from '../../src/pipeline/blocklist.js';

describe('isBlockedDomain', () => {
  it('blocks the exact domain and its subdomains', () => {
    expect(isBlockedDomain('linkedin.com')).toBe(true);
    expect(isBlockedDomain('www.linkedin.com')).toBe(true);
    expect(isBlockedDomain('in.indeed.com')).toBe(true);
    expect(isBlockedDomain('internshala.com')).toBe(true);
    expect(isBlockedDomain('naukri.com')).toBe(true);
    expect(isBlockedDomain('wellfound.com')).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(isBlockedDomain('LinkedIn.com')).toBe(true);
  });

  it('does not block unrelated domains or near-miss suffixes', () => {
    expect(isBlockedDomain('acme-fintech.example.com')).toBe(false);
    expect(isBlockedDomain('notlinkedin.com')).toBe(false);
  });
});
