import { coverableLineCount, formatPercent } from './coverage.js';

/** Job summary for a pull request: both statuses, then changed-line coverage per file. */
export function formatPullRequestSummary({ patch, project }) {
  const lines = [
    '## Coverage',
    '',
    '| Status | Result | Details |',
    '| --- | --- | --- |',
    statusRow('coverage/patch', patch),
    statusRow('coverage/project', project),
    '',
  ];
  if (patch.files.length === 0) return `${lines.join('\n')}\n`;
  lines.push(
    '### Changed lines by file',
    '',
    '| File | Coverage | Covered | Missed lines | Partial lines |',
    '| --- | --- | --- | --- | --- |',
    ...patch.files.map(fileRow),
    '',
  );
  return `${lines.join('\n')}\n`;
}

/** Job summary outside pull requests: project coverage and whether this commit became a baseline. */
export function formatBranchSummary({ projectCoverage, baselineRecorded }) {
  const lines = [
    '## Coverage',
    '',
    `Project coverage: ${projectCoverage === null ? 'no coverable lines' : formatPercent(projectCoverage)}`,
    '',
    baselineRecorded
      ? 'Saved as the coverage baseline for pull requests into this branch.'
      : 'Not saved as a coverage baseline: only pushes to the project branches are.',
    '',
  ];
  return `${lines.join('\n')}\n`;
}

/** Compresses ascending line numbers into ranges: [1, 2, 3, 7] -> "1-3, 7". */
export function formatLineRanges(lineNumbers) {
  const ranges = [];
  for (const lineNumber of lineNumbers) {
    const last = ranges.at(-1);
    if (last && lineNumber === last.end + 1) last.end = lineNumber;
    else ranges.push({ start: lineNumber, end: lineNumber });
  }
  return ranges.map(({ start, end }) => (start === end ? `${start}` : `${start}-${end}`)).join(', ');
}

function statusRow(context, result) {
  const outcome = result.state === 'success' ? 'Passed' : 'Failed';
  return `| ${context} | ${outcome} | ${escapeCell(result.description)} |`;
}

function fileRow(file) {
  const covered = `${file.counts.hits} of ${coverableLineCount(file.counts)}`;
  return `| ${escapeCell(file.path)} | ${formatPercent(file.coverage)} | ${covered} | ${formatLineRanges(file.missedLines)} | ${formatLineRanges(file.partialLines)} |`;
}

// Backslash-escape characters that would end a table cell or start Markdown or HTML formatting.
function escapeCell(text) {
  return text.replace(/[\\|`*_<>[\]]/g, '\\$&');
}
