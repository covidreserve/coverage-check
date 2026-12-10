import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatLcov, mergeReports, parseLcov } from '../src/lcov.js';
import { coverageReport, plainReport } from './fixtures.js';

const workspace = '/home/runner/work/app/app';

describe('parseLcov', () => {
  it('reads line hits and branch hits per source file, ignoring function and summary records', () => {
    const text = [
      'TN:',
      'SF:src/price.ts',
      'FN:1,price',
      'FNDA:3,price',
      'DA:1,3',
      'DA:2,0',
      'DA:3,1,abc123',
      'BRDA:3,0,0,1',
      'BRDA:3,0,1,-',
      'BRF:2',
      'BRH:1',
      'LF:3',
      'LH:2',
      'end_of_record',
      'SF:src/empty.ts',
      'end_of_record',
    ].join('\r\n');

    assert.deepEqual(plainReport(parseLcov(text, { workspace })), {
      'src/price.ts': { lines: { 1: 3, 2: 0, 3: 1 }, branches: { 3: { '0,0': 1, '0,1': 0 } } },
      'src/empty.ts': { lines: {}, branches: {} },
    });
  });

  it('prefixes relative source paths with the subproject path', () => {
    const report = parseLcov('SF:src/map.ts\nDA:1,1\nend_of_record\n', { pathPrefix: 'packages/map-core/', workspace });
    assert.deepEqual([...report.keys()], ['packages/map-core/src/map.ts']);
  });

  it('makes absolute source paths relative to the workspace and ignores the prefix for them', () => {
    const text = `SF:${workspace}/attendee/src/app.ts\nDA:1,1\nend_of_record\n`;
    const report = parseLcov(text, { pathPrefix: 'attendee/', workspace });
    assert.deepEqual([...report.keys()], ['attendee/src/app.ts']);
  });

  it('normalizes ./ in source paths', () => {
    const report = parseLcov('SF:./src/a.ts\nDA:1,1\nend_of_record\n', { pathPrefix: 'attendee', workspace });
    assert.deepEqual([...report.keys()], ['attendee/src/a.ts']);
  });

  it('merges two records for the same file within one lcov', () => {
    const text = 'SF:a.ts\nDA:1,1\nend_of_record\nSF:a.ts\nDA:1,2\nDA:2,0\nend_of_record\n';
    assert.deepEqual(plainReport(parseLcov(text, { workspace })), {
      'a.ts': { lines: { 1: 3, 2: 0 }, branches: {} },
    });
  });

  it('rejects a malformed DA record', () => {
    assert.throws(() => parseLcov('SF:a.ts\nDA:x,1\nend_of_record\n', { workspace }));
  });
});

describe('mergeReports', () => {
  it('sums line hits and unions branches across shards', () => {
    const shardOne = coverageReport({
      'src/a.ts': { lines: { 1: 1, 2: 0 }, branches: { 2: { '0,0': 0, '0,1': 0 } } },
      'src/only-one.ts': { lines: { 1: 0 } },
    });
    const shardTwo = coverageReport({
      'src/a.ts': { lines: { 2: 2, 3: 0 }, branches: { 2: { '0,0': 2 }, 3: { '1,0': 0 } } },
    });

    assert.deepEqual(plainReport(mergeReports([shardOne, shardTwo])), {
      'src/a.ts': { lines: { 1: 1, 2: 2, 3: 0 }, branches: { 2: { '0,0': 2, '0,1': 0 }, 3: { '1,0': 0 } } },
      'src/only-one.ts': { lines: { 1: 0 }, branches: {} },
    });
  });
});

describe('formatLcov', () => {
  it('writes sorted records that parse back to the same report', () => {
    const report = coverageReport({
      'src/b.ts': { lines: { 2: 0, 1: 4 }, branches: { 1: { '0,0': 4, '0,1': 0 } } },
      'src/a.ts': { lines: { 1: 1 } },
    });

    const lcov = formatLcov(report);

    assert.equal(
      lcov,
      [
        'SF:src/a.ts',
        'DA:1,1',
        'end_of_record',
        'SF:src/b.ts',
        'BRDA:1,0,0,4',
        'BRDA:1,0,1,0',
        'DA:1,4',
        'DA:2,0',
        'end_of_record',
        '',
      ].join('\n'),
    );
    assert.deepEqual(plainReport(parseLcov(lcov, { workspace })), plainReport(report));
  });
});
