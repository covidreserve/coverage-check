/** Builds file coverage from plain objects: lines { 3: 1 }, branches { 3: { '0,0': 1, '0,1': 0 } }. */
export function fileCoverage({ lines = {}, branches = {} } = {}) {
  return {
    lines: new Map(Object.entries(lines).map(([lineNumber, hits]) => [Number(lineNumber), hits])),
    branches: new Map(
      Object.entries(branches).map(([lineNumber, taken]) => [Number(lineNumber), new Map(Object.entries(taken))]),
    ),
  };
}

/** Builds a report from { path: { lines, branches } }. */
export function coverageReport(files) {
  return new Map(Object.entries(files).map(([filePath, coverage]) => [filePath, fileCoverage(coverage)]));
}

/** Lines 1..count, each executed `hits` times. */
export function linesWithHits(count, hits, firstLine = 1) {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [firstLine + index, hits]));
}

/** Converts a report back to plain objects so assertions can compare it as a whole. */
export function plainReport(report) {
  return Object.fromEntries(
    [...report].map(([filePath, coverage]) => [
      filePath,
      {
        lines: Object.fromEntries(coverage.lines),
        branches: Object.fromEntries([...coverage.branches].map(([line, taken]) => [line, Object.fromEntries(taken)])),
      },
    ]),
  );
}
