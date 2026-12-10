import path from 'node:path';

/**
 * Coverage of one source file:
 *   lines:    line number -> execution count (lcov DA)
 *   branches: line number -> branch key -> times taken (lcov BRDA)
 * A report maps repository-relative paths to file coverage.
 */

/**
 * Parses lcov text into a report. Source paths are made repository-relative: absolute paths
 * relative to `workspace`, relative paths joined to `pathPrefix` (the subproject the lcov
 * was produced in, e.g. `packages/map-core/`).
 */
export function parseLcov(text, { pathPrefix = '', workspace }) {
  const report = new Map();
  let file = null;
  for (const line of text.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    const tag = separator === -1 ? line.trim() : line.slice(0, separator);
    const value = line.slice(separator + 1);
    if (tag === 'SF') {
      const sourcePath = toRepositoryPath(value.trim(), pathPrefix, workspace);
      file = report.get(sourcePath) ?? emptyFileCoverage();
      report.set(sourcePath, file);
    } else if (tag === 'end_of_record') {
      file = null;
    } else if (file && tag === 'DA') {
      recordLineHits(file, value);
    } else if (file && tag === 'BRDA') {
      recordBranchHits(file, value);
    }
  }
  return report;
}

/** Merges reports of the same commit (test shards, subprojects): hits are summed per line and per branch. */
export function mergeReports(reports) {
  const merged = new Map();
  for (const report of reports) {
    for (const [sourcePath, coverage] of report) {
      const target = merged.get(sourcePath) ?? emptyFileCoverage();
      merged.set(sourcePath, target);
      for (const [lineNumber, hits] of coverage.lines) {
        target.lines.set(lineNumber, (target.lines.get(lineNumber) ?? 0) + hits);
      }
      for (const [lineNumber, branches] of coverage.branches) {
        for (const [branchKey, taken] of branches) addBranchHits(target, lineNumber, branchKey, taken);
      }
    }
  }
  return merged;
}

/** Writes a report back as lcov, with repository-relative paths, sorted for stable output. */
export function formatLcov(report) {
  const records = [...report.keys()].sort().map((sourcePath) => formatRecord(sourcePath, report.get(sourcePath)));
  return records.join('');
}

function formatRecord(sourcePath, coverage) {
  const lines = [`SF:${sourcePath}`];
  for (const lineNumber of [...coverage.branches.keys()].sort((a, b) => a - b)) {
    for (const [branchKey, taken] of coverage.branches.get(lineNumber)) {
      lines.push(`BRDA:${lineNumber},${branchKey},${taken}`);
    }
  }
  for (const lineNumber of [...coverage.lines.keys()].sort((a, b) => a - b)) {
    lines.push(`DA:${lineNumber},${coverage.lines.get(lineNumber)}`);
  }
  lines.push('end_of_record');
  return `${lines.join('\n')}\n`;
}

function toRepositoryPath(sourcePath, pathPrefix, workspace) {
  if (path.isAbsolute(sourcePath)) return path.relative(workspace, sourcePath).split(path.sep).join('/');
  return path.posix.normalize(path.posix.join(pathPrefix, sourcePath));
}

function emptyFileCoverage() {
  return { lines: new Map(), branches: new Map() };
}

// DA:<line>,<hits>[,<checksum>]
function recordLineHits(file, value) {
  const [lineNumber, hits] = value.split(',').map(Number);
  if (!Number.isInteger(lineNumber) || !Number.isFinite(hits)) throw new Error(`malformed lcov line DA:${value}`);
  file.lines.set(lineNumber, (file.lines.get(lineNumber) ?? 0) + hits);
}

// BRDA:<line>,<block>,<branch>,<taken>; taken is `-` when the block never ran.
function recordBranchHits(file, value) {
  const [lineText, block, branch, takenText] = value.split(',');
  const lineNumber = Number(lineText);
  const taken = takenText === '-' ? 0 : Number(takenText);
  if (!Number.isInteger(lineNumber) || !Number.isFinite(taken)) throw new Error(`malformed lcov line BRDA:${value}`);
  addBranchHits(file, lineNumber, `${block},${branch}`, taken);
}

function addBranchHits(file, lineNumber, branchKey, taken) {
  const branches = file.branches.get(lineNumber) ?? new Map();
  file.branches.set(lineNumber, branches);
  branches.set(branchKey, (branches.get(branchKey) ?? 0) + taken);
}
