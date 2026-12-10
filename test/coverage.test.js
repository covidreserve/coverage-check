import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countLines,
  countReportLines,
  coverageHundredths,
  formatPercent,
  lineStatus,
  matchesPathPattern,
  selectFiles,
} from '../src/coverage.js';
import { coverageReport, fileCoverage } from './fixtures.js';

describe('lineStatus', () => {
  const file = fileCoverage({
    lines: { 1: 2, 2: 0, 3: 1, 4: 1, 5: 0, 6: 1 },
    branches: {
      3: { '0,0': 1, '0,1': 0 },
      4: { '0,0': 1, '0,1': 3 },
      5: { '0,0': 0, '0,1': 0 },
      6: { '0,0': 0, '0,1': 0 },
      7: { '0,0': 2 },
      8: { '0,0': 1, '0,1': 0 },
    },
  });

  it('counts a line that ran without branches as a hit', () => {
    assert.equal(lineStatus(file, 1), 'hit');
  });

  it('counts a line that never ran as a miss', () => {
    assert.equal(lineStatus(file, 2), 'miss');
  });

  it('counts a line with only some branches taken as partial', () => {
    assert.equal(lineStatus(file, 3), 'partial');
  });

  it('counts a line with every branch taken as a hit', () => {
    assert.equal(lineStatus(file, 4), 'hit');
  });

  it('counts a line that never ran as a miss when none of its branches were taken', () => {
    assert.equal(lineStatus(file, 5), 'miss');
  });

  it('counts a line that ran as a miss when none of its branches were taken', () => {
    assert.equal(lineStatus(file, 6), 'miss');
  });

  it('counts a line that only has branch data by its branches', () => {
    assert.deepEqual([lineStatus(file, 7), lineStatus(file, 8)], ['hit', 'partial']);
  });

  it('returns null for a line lcov does not list', () => {
    assert.equal(lineStatus(file, 99), null);
  });

  it('counts hits, misses and partials over the requested lines only', () => {
    assert.deepEqual(countLines(file, [1, 2, 3, 99]), { hits: 1, misses: 1, partials: 1 });
  });
});

describe('countReportLines', () => {
  it('counts lines listed by line data or by branch data only', () => {
    const report = coverageReport({
      'src/a.ts': { lines: { 1: 1, 2: 0 }, branches: { 2: { '0,0': 1, '0,1': 0 }, 5: { '0,0': 1 } } },
      'src/b.ts': { lines: { 1: 0 } },
    });
    assert.deepEqual(countReportLines(report), { hits: 2, misses: 1, partials: 1 });
  });
});

describe('coverageHundredths', () => {
  it('counts partial lines as not covered', () => {
    assert.equal(coverageHundredths({ hits: 1, misses: 0, partials: 1 }), 5000);
  });

  it('rounds down to two decimals', () => {
    // 2/3 = 66.666...% -> 66.66%
    assert.equal(formatPercent(coverageHundredths({ hits: 2, misses: 1, partials: 0 })), '66.66%');
  });

  it('rounds 85.999% down to 85.99%', () => {
    assert.equal(coverageHundredths({ hits: 85999, misses: 14001, partials: 0 }), 8599);
  });

  it('returns null when no line is coverable', () => {
    assert.equal(coverageHundredths({ hits: 0, misses: 0, partials: 0 }), null);
  });
});

describe('matchesPathPattern', () => {
  const cases = [
    ['src/app/page.tsx', '**/*.tsx', true],
    ['page.tsx', '**/*.tsx', true],
    ['.storybook/preview.tsx', '**/*.tsx', true],
    ['src/page.ts', '**/*.tsx', false],
    ['vitest.config.ts', '**/*.config.*', true],
    ['src/e2e/flows/login.ts', 'src/e2e/**', true],
    ['src/e2e-utils.ts', 'src/e2e/**', false],
    ['cdk/lib/stack.ts', 'cdk', true],
    ['cdkx/stack.ts', 'cdk', false],
    ['src/lib/cli.ts', 'src/lib/cli.ts', true],
    ['src/lib/cli.tsx', 'src/lib/cli.ts', false],
    ['attendee/src/app.ts', 'attendee/src', true],
    ['attendee/src/app.ts', './attendee/src/', true],
    ['src/lib/a.ts', 'src/*.ts', false],
    ['src/a.ts', 'src/?.ts', true],
    ['packages/x/coverage/lcov.ts', '**/coverage/**', true],
    ['src/a+b.ts', 'src/a+b.ts', true],
  ];
  for (const [filePath, pattern, expected] of cases) {
    it(`${expected ? 'matches' : 'does not match'} ${filePath} with ${pattern}`, () => {
      assert.equal(matchesPathPattern(filePath, pattern), expected);
    });
  }
});

describe('selectFiles', () => {
  it('keeps files under the project paths that are not ignored', () => {
    const report = coverageReport({ 'src/a.ts': {}, 'src/a.tsx': {}, 'scripts/b.ts': {}, 'lib/c.ts': {} });
    const selected = selectFiles(report, { paths: ['src', 'lib'], ignore: ['**/*.tsx'] });
    assert.deepEqual([...selected.keys()], ['src/a.ts', 'lib/c.ts']);
  });

  it('keeps every file that is not ignored when no paths are set', () => {
    const report = coverageReport({ 'src/a.ts': {}, 'cdk/stack.ts': {} });
    assert.deepEqual([...selectFiles(report, { paths: [], ignore: ['cdk'] }).keys()], ['src/a.ts']);
  });
});
