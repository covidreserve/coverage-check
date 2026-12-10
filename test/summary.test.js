import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatBranchSummary, formatLineRanges, formatPullRequestSummary } from '../src/summary.js';

describe('formatPullRequestSummary', () => {
  it('shows both statuses and the changed-line coverage of each file', () => {
    const patch = {
      state: 'failure',
      description: '75.00% of 4 changed lines covered (required 85.00%)',
      files: [
        {
          path: 'src/a|b.ts',
          counts: { hits: 3, misses: 1, partials: 0 },
          coverage: 7500,
          missedLines: [4],
          partialLines: [],
        },
      ],
    };
    const project = { state: 'success', description: '90.00% (base 90.50%, required 89.50%)' };

    assert.equal(
      formatPullRequestSummary({ patch, project }),
      [
        '## Coverage',
        '',
        '| Status | Result | Details |',
        '| --- | --- | --- |',
        '| coverage/patch | Failed | 75.00% of 4 changed lines covered (required 85.00%) |',
        '| coverage/project | Passed | 90.00% (base 90.50%, required 89.50%) |',
        '',
        '### Changed lines by file',
        '',
        '| File | Coverage | Covered | Missed lines | Partial lines |',
        '| --- | --- | --- | --- | --- |',
        '| src/a\\|b.ts | 75.00% | 3 of 4 | 4 |  |',
        '',
        '',
      ].join('\n'),
    );
  });

  it('omits the file table when no coverable line changed', () => {
    const patch = { state: 'success', description: 'No coverable lines changed', files: [] };
    const project = { state: 'success', description: 'Not evaluated on this branch' };

    assert.equal(
      formatPullRequestSummary({ patch, project }),
      [
        '## Coverage',
        '',
        '| Status | Result | Details |',
        '| --- | --- | --- |',
        '| coverage/patch | Passed | No coverable lines changed |',
        '| coverage/project | Passed | Not evaluated on this branch |',
        '',
        '',
      ].join('\n'),
    );
  });
});

describe('formatBranchSummary', () => {
  it('reports project coverage and the recorded baseline', () => {
    assert.equal(
      formatBranchSummary({ projectCoverage: 8231, baselineRecorded: true }),
      '## Coverage\n\nProject coverage: 82.31%\n\nSaved as the coverage baseline for pull requests into this branch.\n\n',
    );
  });
});

describe('formatLineRanges', () => {
  it('collapses consecutive line numbers into ranges', () => {
    assert.equal(formatLineRanges([1, 2, 3, 7, 9, 10]), '1-3, 7, 9-10');
  });
});
