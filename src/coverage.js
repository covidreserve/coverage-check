/**
 * Line coverage with the rules of Codecov's lcov processor: a line with branches (lcov BRDA) is a
 * hit when every branch was taken, a miss when none was, and partial otherwise; any other line
 * listed by lcov (DA) is a hit when it ran and a miss when it did not.
 * Coverage = hits / (hits + misses + partials), kept as whole hundredths of a percent and
 * rounded down, so 85.999% is 85.99%.
 */

export const NO_LINES = Object.freeze({ hits: 0, misses: 0, partials: 0 });

/** Returns `hit`, `miss`, `partial`, or null when the line is not coverable. */
export function lineStatus(fileCoverage, lineNumber) {
  const branches = fileCoverage.branches.get(lineNumber);
  if (branches) return branchLineStatus(branches);
  const hits = fileCoverage.lines.get(lineNumber);
  if (hits === undefined) return null;
  return hits > 0 ? 'hit' : 'miss';
}

export function countLines(fileCoverage, lineNumbers) {
  const counts = { hits: 0, misses: 0, partials: 0 };
  for (const lineNumber of lineNumbers) {
    const status = lineStatus(fileCoverage, lineNumber);
    if (status === 'hit') counts.hits += 1;
    if (status === 'miss') counts.misses += 1;
    if (status === 'partial') counts.partials += 1;
  }
  return counts;
}

export function countReportLines(report) {
  let counts = NO_LINES;
  for (const fileCoverage of report.values()) {
    const coverableLines = new Set([...fileCoverage.lines.keys(), ...fileCoverage.branches.keys()]);
    counts = addCounts(counts, countLines(fileCoverage, coverableLines));
  }
  return counts;
}

export function addCounts(first, second) {
  return {
    hits: first.hits + second.hits,
    misses: first.misses + second.misses,
    partials: first.partials + second.partials,
  };
}

export function coverableLineCount(counts) {
  return counts.hits + counts.misses + counts.partials;
}

/** Coverage in whole hundredths of a percent (8550 = 85.50%), rounded down; null when nothing is coverable. */
export function coverageHundredths(counts) {
  const coverable = coverableLineCount(counts);
  if (coverable === 0) return null;
  return Math.floor((counts.hits * 10000) / coverable);
}

/** Converts a configured percent (85, 0.5) to whole hundredths. */
export function percentToHundredths(percent) {
  return Math.round(percent * 100);
}

export function formatPercent(hundredths) {
  return `${(hundredths / 100).toFixed(2)}%`;
}

/** Keeps the files under `paths` (all files when empty) that no `ignore` pattern matches. */
export function selectFiles(report, { paths, ignore }) {
  const selected = new Map();
  for (const [filePath, fileCoverage] of report) {
    if (paths.length > 0 && !paths.some((pattern) => matchesPathPattern(filePath, pattern))) continue;
    if (ignore.some((pattern) => matchesPathPattern(filePath, pattern))) continue;
    selected.set(filePath, fileCoverage);
  }
  return selected;
}

/**
 * Glob match against a repository-relative path. A pattern matching one of the path's parent
 * directories matches the path too, so `cdk` and `src/e2e` cover everything below them.
 * `*` and `?` stay within one directory, `**` crosses directories, and dot files are not special.
 */
export function matchesPathPattern(filePath, pattern) {
  const expression = globToRegExp(pattern);
  const segments = filePath.split('/');
  for (let length = segments.length; length > 0; length -= 1) {
    if (expression.test(segments.slice(0, length).join('/'))) return true;
  }
  return false;
}

function branchLineStatus(branches) {
  const takenCount = [...branches.values()].filter((taken) => taken > 0).length;
  if (takenCount === branches.size) return 'hit';
  if (takenCount === 0) return 'miss';
  return 'partial';
}

function globToRegExp(pattern) {
  // Drop a leading `./` and a trailing `/`: `./src/` means the same directory as `src`.
  const normalized = pattern.replace(/^\.\//, '').replace(/\/$/, '');
  let source = '';
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (normalized.startsWith('**/', index)) {
      source += '(?:.*/)?';
      index += 2;
    } else if (normalized.startsWith('**', index)) {
      source += '.*';
      index += 1;
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      // Escape every regular expression metacharacter so it matches itself.
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}
