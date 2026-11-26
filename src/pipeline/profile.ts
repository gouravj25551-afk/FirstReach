import { readFile } from 'node:fs/promises';
import { ProfileSchema, ProjectSchema, type Profile, type Project } from './types.js';

export interface ProfileData {
  profile: Profile;
  project: Project;
}

function extractField(section: string, field: string): string | undefined {
  const match = section.match(new RegExp(`^-\\s*${field}:\\s*(.+)$`, 'mi'));
  return match?.[1]?.trim();
}

/**
 * Minimal parser for the `profile.example.md` convention — deliberately not
 * a general markdown/YAML parser, just enough structure for a user to fill
 * in by hand. Validated with Zod so a malformed profile fails loudly instead
 * of silently drafting with missing data.
 */
export function parseProfileMarkdown(markdown: string): ProfileData {
  const projectHeadingIndex = markdown.search(/^##\s*Project/im);
  const profileSection =
    projectHeadingIndex === -1 ? markdown : markdown.slice(0, projectHeadingIndex);
  const projectSection = projectHeadingIndex === -1 ? '' : markdown.slice(projectHeadingIndex);

  const profileResult = ProfileSchema.safeParse({
    name: extractField(profileSection, 'Name'),
    pitch: extractField(profileSection, 'Pitch'),
    contactLine: extractField(profileSection, 'Contact'),
  });
  if (!profileResult.success) {
    throw new Error(`Profile file is missing required fields: ${profileResult.error.message}`);
  }

  const projectResult = ProjectSchema.safeParse({
    name: extractField(projectSection, 'Name'),
    description: extractField(projectSection, 'Description'),
    url: extractField(projectSection, 'URL'),
  });
  if (!projectResult.success) {
    throw new Error(`Profile file's Project section is incomplete: ${projectResult.error.message}`);
  }

  return { profile: profileResult.data, project: projectResult.data };
}

export async function loadProfile(filePath: string): Promise<ProfileData> {
  let markdown: string;
  try {
    markdown = await readFile(filePath, 'utf8');
  } catch {
    throw new Error(
      `Could not read profile file at "${filePath}". Copy profile.example.md to profile.md and fill it in.`,
    );
  }
  return parseProfileMarkdown(markdown);
}
