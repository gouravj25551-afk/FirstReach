import { describe, expect, it } from 'vitest';
import { isAllowedByRobots } from '../../src/pipeline/robots.js';

describe('isAllowedByRobots', () => {
  it('allows everything when there are no matching rules', () => {
    expect(isAllowedByRobots('', '/careers')).toBe(true);
    expect(isAllowedByRobots('User-agent: *\n', '/careers')).toBe(true);
  });

  it('disallows paths under a Disallow prefix', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /\n';
    expect(isAllowedByRobots(robotsTxt, '/careers')).toBe(false);
    expect(isAllowedByRobots(robotsTxt, '/')).toBe(false);
  });

  it('lets a more specific Allow override a broader Disallow', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /careers/\nAllow: /careers/apply/\n';
    expect(isAllowedByRobots(robotsTxt, '/careers/apply/123')).toBe(true);
    expect(isAllowedByRobots(robotsTxt, '/careers/listing')).toBe(false);
  });

  it('ignores rules under a non-wildcard user-agent group', () => {
    const robotsTxt = 'User-agent: SomeOtherBot\nDisallow: /\n';
    expect(isAllowedByRobots(robotsTxt, '/careers')).toBe(true);
  });
});
