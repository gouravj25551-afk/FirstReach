import type { Profile } from '../pipeline/types.js';

export const OPT_OUT_LINE = "Reply STOP and I won't contact you again.";

export class MissingFooterError extends Error {}

/**
 * The footer is appended by code, never written by the AI — the three
 * things it must contain (sender name, a real contact line, opt-out) are
 * compliance-critical, so they can't depend on the model remembering to
 * include them every time.
 */
export function buildFooter(profile: Profile): string {
  return `\n\n--\n${profile.name}\n${profile.contactLine}\n${OPT_OUT_LINE}`;
}

export function composeFinalEmail(
  draft: { subject: string; body: string },
  profile: Profile,
): { subject: string; text: string } {
  return { subject: draft.subject, text: draft.body + buildFooter(profile) };
}

/**
 * Belt-and-suspenders check right before sending: confirms the composed
 * text actually contains all three required footer pieces, in case a future
 * change ever lets a draft's body or profile data skip the footer builder.
 */
export function assertHasRequiredFooter(text: string, profile: Profile): void {
  if (!text.includes(profile.name)) {
    throw new MissingFooterError("Email is missing the sender's name in its footer.");
  }
  if (!text.includes(profile.contactLine)) {
    throw new MissingFooterError('Email is missing a contact line in its footer.');
  }
  if (!/reply\s+stop/i.test(text)) {
    throw new MissingFooterError('Email is missing the opt-out line ("reply STOP...").');
  }
}
