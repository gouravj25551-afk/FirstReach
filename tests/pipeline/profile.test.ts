import { describe, expect, it } from 'vitest';
import { loadProfile, parseProfileMarkdown } from '../../src/pipeline/profile.js';

const VALID_MARKDOWN = `# Profile

- Name: Priya Shah
- Pitch: Final-year CS student focused on backend systems.
- Contact: 123 Example Street, Bangalore

## Project

- Name: ledgerlite
- Description: A small double-entry ledger library in TypeScript.
- URL: https://github.com/example/ledgerlite
`;

describe('parseProfileMarkdown', () => {
  it('parses a well-formed profile file', () => {
    const { profile, project } = parseProfileMarkdown(VALID_MARKDOWN);
    expect(profile).toEqual({
      name: 'Priya Shah',
      pitch: 'Final-year CS student focused on backend systems.',
      contactLine: '123 Example Street, Bangalore',
    });
    expect(project).toEqual({
      name: 'ledgerlite',
      description: 'A small double-entry ledger library in TypeScript.',
      url: 'https://github.com/example/ledgerlite',
    });
  });

  it('allows an omitted project URL', () => {
    const markdown = VALID_MARKDOWN.replace(/- URL:.*\n/, '');
    const { project } = parseProfileMarkdown(markdown);
    expect(project.url).toBeUndefined();
  });

  it('throws a clear error when the profile section is missing a field', () => {
    const markdown = VALID_MARKDOWN.replace(/- Pitch:.*\n/, '');
    expect(() => parseProfileMarkdown(markdown)).toThrow(/Profile file is missing required fields/);
  });

  it('throws a clear error when the profile is missing a contact line', () => {
    const markdown = VALID_MARKDOWN.replace(/- Contact:.*\n/, '');
    expect(() => parseProfileMarkdown(markdown)).toThrow(/Profile file is missing required fields/);
  });

  it('throws a clear error when the project section is missing a field', () => {
    const markdown = VALID_MARKDOWN.replace(/- Description:.*\n/, '');
    expect(() => parseProfileMarkdown(markdown)).toThrow(/Project section is incomplete/);
  });
});

describe('loadProfile', () => {
  it('throws a friendly error pointing at profile.example.md when the file is missing', async () => {
    await expect(loadProfile('/tmp/does-not-exist-niche-outreach-profile.md')).rejects.toThrow(
      /Copy profile.example.md to profile.md/,
    );
  });
});
