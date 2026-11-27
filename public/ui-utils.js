// Pure UI-logic helpers, shared between the pages (as ES module imports)
// and the test suite (tests/ui/*.test.ts imports this file directly — no
// DOM access here, so it runs the same under Node and in the browser).

// Patterns matched against real error messages this codebase actually
// throws (see src/ai/anthropic-provider.ts, src/ai/queue.ts) — never a
// guess at what might go wrong, only what's been seen to.
const RUN_ERROR_HINTS = [
  {
    pattern: /did not match the expected shape/i,
    hint: "The AI's response didn't match what the pipeline expected. Try again, or check AI_MODEL in .env.",
  },
  {
    pattern: /timed out after .* waiting for a response/i,
    hint: 'No one answered the Claude Code request in time. Run the matching /niche-plan, /niche-extract, or /niche-draft skill, or raise AI_QUEUE_TIMEOUT_MS in .env.',
  },
  {
    pattern: /contained no text block|was not valid JSON/i,
    hint: "The AI's response couldn't be read. Try again — if it keeps happening, check AI_MODEL in .env.",
  },
  {
    pattern: /401|authentication_error|invalid x-api-key/i,
    hint: 'The Anthropic API rejected the request. Check AI_API_KEY in .env.',
  },
];

/**
 * Pairs a raw error message with an actionable hint when the message
 * matches a known, verified failure mode. Returns hint: null for anything
 * else — we never invent advice for an error we don't recognize.
 */
export function describeRunError(message) {
  const match = RUN_ERROR_HINTS.find((entry) => entry.pattern.test(message));
  return { message, hint: match ? match.hint : null };
}

/**
 * Copy for the "nothing to show" states on the search page. Centralized so
 * the wording (and what it explains to do next) is tested once.
 */
export function emptyStateMessage(kind, details = {}) {
  if (kind === 'noSearchResults') {
    const { skippedCount = 0, droppedCount = 0 } = details;
    const extra = [];
    if (skippedCount > 0) {
      extra.push(`${skippedCount} page${skippedCount === 1 ? '' : 's'} skipped`);
    }
    if (droppedCount > 0) {
      extra.push(`${droppedCount} role${droppedCount === 1 ? '' : 's'} dropped for invalid data`);
    }
    const detail = extra.length > 0 ? ` (${extra.join(', ')})` : '';
    return (
      `No roles found${detail}. Try a broader niche, a nearby location, or check ` +
      '"Browse stored companies & filters" below for earlier results.'
    );
  }
  if (kind === 'noFilteredResults') {
    return 'No stored companies match these filters. Try widening the trust range or clearing a filter.';
  }
  return 'Nothing here yet.';
}

/**
 * The trust score as a single number + label, color-coded by range — but
 * color is always paired with the number/label text, never the only
 * signal. "Unknown" (score === null) is always neutral, never a warning
 * color — missing data isn't evidence against a company.
 */
export function trustScoreBadge(score) {
  if (score === null || score === undefined) {
    return { label: 'Unknown', className: 'badge-neutral' };
  }
  if (score >= 70) {
    return { label: `${score}/100`, className: 'badge-success' };
  }
  if (score >= 40) {
    return { label: `${score}/100`, className: 'badge-warning' };
  }
  return { label: `${score}/100`, className: 'badge-danger' };
}

const SIGNAL_STATUS_BADGES = {
  found: 'badge-success',
  not_found: 'badge-danger',
  unknown: 'badge-neutral',
  skipped_no_key: 'badge-neutral',
  manual_check: 'badge-neutral',
};

/** Per-signal status badge — unknown/skipped/manual are all neutral, never red. */
export function signalStatusBadge(status) {
  return {
    label: status.replace(/_/g, ' '),
    className: SIGNAL_STATUS_BADGES[status] ?? 'badge-neutral',
  };
}

// Draft/tracker status → badge color. Shared by the approvals and tracker
// pages so the same status always looks the same everywhere.
const DRAFT_STATUS_BADGES = {
  draft: 'badge-info',
  approved: 'badge-success',
  rejected: 'badge-danger',
  sent: 'badge-neutral',
  replied: 'badge-info',
  followed_up: 'badge-warning',
  opted_out: 'badge-neutral',
};

export function statusBadge(status) {
  return {
    label: status.replace(/_/g, ' '),
    className: DRAFT_STATUS_BADGES[status] ?? 'badge-neutral',
  };
}

/**
 * Client-side sort over an already-fetched row array (the tracker loads
 * everything in one request; sorting the table doesn't need another API
 * call). Rows missing the sort key always sort last, regardless of
 * direction — "no data yet" isn't the same as "the lowest value".
 */
export function sortRows(rows, key, direction = 'asc') {
  const sign = direction === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (av < bv) return -1 * sign;
    if (av > bv) return 1 * sign;
    return 0;
  });
}
