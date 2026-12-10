import {
  NO_LINES,
  addCounts,
  countLines,
  countReportLines,
  coverableLineCount,
  coverageHundredths,
  formatPercent,
  lineStatus,
  percentToHundredths,
  selectFiles,
} from './coverage.js';

/**
 * Patch coverage: the changed lines that are coverable and not ignored.
 * Passes when coverage >= target - threshold; a change without coverable lines passes.
 */
export function evaluatePatchCoverage({ report, changedLines, requirement, ignore }) {
  const files = describeChangedFiles(selectFiles(report, { paths: [], ignore }), changedLines);
  const counts = files.reduce((total, file) => addCounts(total, file.counts), NO_LINES);
  const coverage = coverageHundredths(counts);
  const required = percentToHundredths(requirement.target) - percentToHundredths(requirement.threshold);
  if (coverage === null) {
    return { state: 'success', description: 'No coverable lines changed', coverage, required, counts, files };
  }
  return {
    state: coverage >= required ? 'success' : 'failure',
    description: `${formatPercent(coverage)} of ${coverableLineCount(counts)} changed lines covered (required ${formatPercent(required)})`,
    coverage,
    required,
    counts,
    files,
  };
}

/**
 * Project coverage: all files under `paths`, ignored files excluded.
 * `target: auto` compares with the base commit's coverage and passes when head >= base - threshold;
 * a numeric target passes when head >= target - threshold. Auto without a baseline passes.
 */
export function evaluateProjectCoverage({ headReport, baseReport, requirement, ignore }) {
  const scope = { paths: requirement.paths, ignore };
  const head = coverageHundredths(countReportLines(selectFiles(headReport, scope)));
  const base = baseReport ? coverageHundredths(countReportLines(selectFiles(baseReport, scope))) : null;
  if (head === null) {
    return { state: 'success', description: 'No coverable lines in the project', head, base, required: null };
  }
  if (requirement.target === 'auto' && base === null) {
    return { state: 'success', description: `${formatPercent(head)} (no baseline yet)`, head, base, required: null };
  }
  const target = requirement.target === 'auto' ? base : percentToHundredths(requirement.target);
  const required = target - percentToHundredths(requirement.threshold);
  const comparison = base === null ? '' : `base ${formatPercent(base)}, `;
  return {
    state: head >= required ? 'success' : 'failure',
    description: `${formatPercent(head)} (${comparison}required ${formatPercent(required)})`,
    head,
    base,
    required,
  };
}

/** Result for branches outside `project.branches`, where Codecov does not evaluate the project either. */
export function projectNotEvaluated() {
  return { state: 'success', description: 'Not evaluated on this branch', head: null, base: null, required: null };
}

function describeChangedFiles(report, changedLines) {
  const files = [];
  for (const [filePath, lineNumbers] of changedLines) {
    const fileCoverage = report.get(filePath);
    if (!fileCoverage) continue;
    const counts = countLines(fileCoverage, lineNumbers);
    if (coverableLineCount(counts) === 0) continue;
    files.push({
      path: filePath,
      counts,
      coverage: coverageHundredths(counts),
      missedLines: lineNumbers.filter((lineNumber) => lineStatus(fileCoverage, lineNumber) === 'miss'),
      partialLines: lineNumbers.filter((lineNumber) => lineStatus(fileCoverage, lineNumber) === 'partial'),
    });
  }
  return files.sort((first, second) => first.path.localeCompare(second.path));
}
