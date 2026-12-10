import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluatePatchCoverage, evaluateProjectCoverage } from '../src/evaluation.js';
import { coverageReport, linesWithHits } from './fixtures.js';

describe('evaluatePatchCoverage', () => {
  const report = coverageReport({
    'src/a.ts': {
      lines: { ...linesWithHits(8, 1), 9: 0, 10: 1 },
      branches: { 10: { '0,0': 1, '0,1': 0 } },
    },
    'src/view.tsx': { lines: { 1: 0 } },
  });
  const changedLines = new Map([
    ['src/a.ts', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
    ['src/view.tsx', [1]],
    ['README.md', [1, 2]],
  ]);

  function evaluate(target, threshold) {
    return evaluatePatchCoverage({ report, changedLines, requirement: { target, threshold }, ignore: ['**/*.tsx'] });
  }

  it('reports coverable, non-ignored changed lines with missed and partial line numbers', () => {
    assert.deepEqual(evaluate(80, 0), {
      state: 'success',
      description: '80.00% of 10 changed lines covered (required 80.00%)',
      coverage: 8000,
      required: 8000,
      counts: { hits: 8, misses: 1, partials: 1 },
      files: [
        {
          path: 'src/a.ts',
          counts: { hits: 8, misses: 1, partials: 1 },
          coverage: 8000,
          missedLines: [9],
          partialLines: [10],
        },
      ],
    });
  });

  it('fails just below target minus threshold', () => {
    assert.equal(evaluate(85, 4.99).state, 'failure');
  });

  it('passes exactly at target minus threshold', () => {
    assert.equal(evaluate(85, 5).state, 'success');
  });

  it('passes when no changed line is coverable', () => {
    const result = evaluatePatchCoverage({
      report,
      changedLines: new Map([['README.md', [1]], ['src/view.tsx', [1]]]),
      requirement: { target: 90, threshold: 0 },
      ignore: ['**/*.tsx'],
    });
    assert.equal(result.state, 'success');
    assert.equal(result.description, 'No coverable lines changed');
  });
});

describe('evaluateProjectCoverage', () => {
  // src: 9 of 10 lines covered (90.00%); scripts/ is outside the project paths.
  const headReport = coverageReport({
    'src/a.ts': { lines: { ...linesWithHits(9, 1), 10: 0 } },
    'src/ignored.ts': { lines: { 1: 0 } },
    'scripts/tool.ts': { lines: { 1: 0 } },
  });
  // src: 91 of 100 lines covered (91.00%).
  const baseReport = coverageReport({
    'src/a.ts': { lines: { ...linesWithHits(91, 1), ...linesWithHits(9, 0, 92) } },
  });

  function evaluate(requirement, base = baseReport) {
    return evaluateProjectCoverage({
      headReport,
      baseReport: base,
      requirement: { paths: ['src'], ...requirement },
      ignore: ['src/ignored.ts'],
    });
  }

  it('passes an auto target when the drop from base stays within the threshold', () => {
    assert.deepEqual(evaluate({ target: 'auto', threshold: 1 }), {
      state: 'success',
      description: '90.00% (base 91.00%, required 90.00%)',
      head: 9000,
      base: 9100,
      required: 9000,
    });
  });

  it('fails an auto target when coverage drops by more than the threshold', () => {
    assert.equal(evaluate({ target: 'auto', threshold: 0.99 }).state, 'failure');
  });

  it('passes an auto target without a baseline', () => {
    const result = evaluate({ target: 'auto', threshold: 0 }, null);
    assert.equal(result.state, 'success');
    assert.equal(result.description, '90.00% (no baseline yet)');
  });

  it('compares a numeric target with head coverage, not base coverage', () => {
    assert.deepEqual(evaluate({ target: 90, threshold: 0 }), {
      state: 'success',
      description: '90.00% (base 91.00%, required 90.00%)',
      head: 9000,
      base: 9100,
      required: 9000,
    });
  });

  it('fails a numeric target below target minus threshold', () => {
    assert.equal(evaluate({ target: 95, threshold: 4.99 }, null).state, 'failure');
  });

  it('passes when the project has no coverable lines', () => {
    const result = evaluateProjectCoverage({
      headReport,
      baseReport: null,
      requirement: { target: 90, threshold: 0, paths: ['lib'] },
      ignore: [],
    });
    assert.equal(result.state, 'success');
  });
});
