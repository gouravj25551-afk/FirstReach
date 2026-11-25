// Minimal robots.txt parser: only understands `User-agent: *` and
// `Disallow`/`Allow` prefix rules, which covers the vast majority of
// real-world robots.txt files and is all this tool needs.

interface Rule {
  type: 'allow' | 'disallow';
  prefix: string;
}

function parseRules(robotsTxt: string): Rule[] {
  const rules: Rule[] = [];
  let inWildcardGroup = false;

  for (const rawLine of robotsTxt.split('\n')) {
    const line = rawLine.split('#')[0]?.trim() ?? '';
    if (!line) continue;

    const [rawKey, ...rest] = line.split(':');
    const key = rawKey?.trim().toLowerCase();
    const value = rest.join(':').trim();

    if (key === 'user-agent') {
      inWildcardGroup = value === '*';
    } else if (inWildcardGroup && key === 'disallow' && value !== '') {
      rules.push({ type: 'disallow', prefix: value });
    } else if (inWildcardGroup && key === 'allow' && value !== '') {
      rules.push({ type: 'allow', prefix: value });
    }
  }

  return rules;
}

/**
 * Longest-matching-prefix wins, same as the de-facto robots.txt convention.
 * No matching rule means the path is allowed.
 */
export function isAllowedByRobots(robotsTxt: string, pathname: string): boolean {
  const rules = parseRules(robotsTxt);
  let best: Rule | null = null;

  for (const rule of rules) {
    if (pathname.startsWith(rule.prefix)) {
      if (!best || rule.prefix.length > best.prefix.length) {
        best = rule;
      }
    }
  }

  return best === null || best.type === 'allow';
}
