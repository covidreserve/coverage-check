import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GitHubApiError } from '../src/github.js';
import { loadCoverageReport, parseLcovInputs, runCoverageCheck } from '../src/run.js';
import { plainReport } from './fixtures.js';

const workspace = '/work/app';
function coverageConfig({ branches = null } = {}) {
  return [
    'patch:',
    '  target: 80',
    '  threshold: 0',
    'project:',
    '  target: auto',
    '  threshold: 1',
    '  paths: [src]',
    ...(branches ? [`  branches: [${branches.join(', ')}]`] : []),
    'ignore:',
    '  - "**/*.tsx"',
  ].join('\n');
}
const config = coverageConfig();

// src/a.ts lines 1-4 run, line 5 never ran: 80.00% of the project.
const headLcov = 'SF:src/a.ts\nDA:1,1\nDA:2,1\nDA:3,1\nDA:4,1\nDA:5,0\nend_of_record\n';
// Baseline: src/a.ts 9 of 10 lines covered, 90.00%.
const baselineLcov = `SF:src/a.ts\n${Array.from({ length: 10 }, (_, index) => `DA:${index + 1},${index < 9 ? 1 : 0}`).join('\n')}\nend_of_record\n`;

function pullRequestContext(overrides = {}) {
  return {
    workspace,
    eventName: 'pull_request',
    event: {
      pull_request: { base: { ref: 'dev' }, head: { sha: 'head-sha' } },
      repository: { default_branch: 'dev' },
    },
    ref: 'refs/pull/7/merge',
    runUrl: 'https://github.com/acme/app/actions/runs/7',
    configPath: '.github/coverage.yml',
    lcovInputs: [{ pattern: 'coverage/lcov.info', pathPrefix: '' }],
    ...overrides,
  };
}

function diffOf(path, lineNumbers) {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,0 +${lineNumbers[0]},${lineNumbers.length} @@`,
    ...lineNumbers.map(() => '+line'),
  ].join('\n');
}

/** Fake runner services; `files` maps workspace paths to contents. */
function fakeServices({ files, diff = '', baseline = null, statusError = null }) {
  const calls = { statuses: [], summaries: [], uploads: [], errors: [], warnings: [] };
  const services = {
    readFile: (filePath) => {
      if (!(filePath in files)) throw new Error(`missing ${filePath}`);
      return files[filePath];
    },
    findFiles: (pattern) => (pattern in files ? [pattern] : []),
    sourceFileExists: () => true,
    git: {
      mergeBase: (ref) => (ref === 'origin/dev' ? 'merge-base' : 'unexpected'),
      changedLinesDiff: (mergeBase) => (mergeBase === 'merge-base' ? diff : ''),
      firstParentAncestors: (commit) => [commit, 'parent'],
    },
    github: {
      async setCommitStatus(sha, status) {
        if (statusError) throw statusError;
        calls.statuses.push({ sha, ...status });
      },
      async listArtifacts() {
        if (!baseline) return [];
        return [{ id: 1, expired: false, workflow_run: { id: 9, head_sha: 'parent', head_branch: 'dev' } }];
      },
      async getWorkflowRun(runId) {
        return { id: runId, conclusion: 'success' };
      },
      async downloadArtifact() {
        return baseline;
      },
    },
    uploadBaseline: async (lcov) => calls.uploads.push(lcov),
    appendSummary: (markdown) => calls.summaries.push(markdown),
    log: {
      info: () => {},
      warning: (message) => calls.warnings.push(message),
      error: (message) => calls.errors.push(message),
    },
  };
  return { services, calls };
}

describe('runCoverageCheck on a pull request', () => {
  it('posts both statuses on the head commit and does not fail the step for project coverage', async () => {
    const { services, calls } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
      diff: diffOf('src/a.ts', [1, 2, 3, 4, 5]),
      baseline: baselineLcov,
    });

    const result = await runCoverageCheck(pullRequestContext(), services);

    assert.deepEqual(result, { failed: false });
    assert.deepEqual(calls.statuses, [
      {
        sha: 'head-sha',
        context: 'coverage/patch',
        state: 'success',
        description: '80.00% of 5 changed lines covered (required 80.00%)',
        targetUrl: 'https://github.com/acme/app/actions/runs/7',
      },
      {
        sha: 'head-sha',
        context: 'coverage/project',
        state: 'failure',
        description: '80.00% (base 90.00%, required 89.00%)',
        targetUrl: 'https://github.com/acme/app/actions/runs/7',
      },
    ]);
    assert.equal(calls.summaries.length, 1);
    assert.deepEqual(calls.uploads, []);
  });

  it('fails the step when patch coverage is below target', async () => {
    const { services, calls } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
      diff: diffOf('src/a.ts', [4, 5]),
    });

    const result = await runCoverageCheck(pullRequestContext(), services);

    assert.deepEqual(result, { failed: true });
    assert.equal(calls.statuses[0].state, 'failure');
    assert.equal(calls.errors.length, 1);
  });

  it('passes project without a baseline', async () => {
    const { services, calls } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
    });

    await runCoverageCheck(pullRequestContext(), services);

    assert.deepEqual(
      calls.statuses.map(({ context, state, description }) => ({ context, state, description })),
      [
        { context: 'coverage/patch', state: 'success', description: 'No coverable lines changed' },
        { context: 'coverage/project', state: 'success', description: '80.00% (no baseline yet)' },
      ],
    );
  });

  it('skips project for pull requests into branches outside project.branches', async () => {
    const context = pullRequestContext();
    context.event.pull_request.base.ref = 'release';
    const { services, calls } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
    });

    await runCoverageCheck(context, services);

    assert.equal(calls.statuses[1].description, 'Not evaluated on this branch');
    assert.equal(calls.statuses[1].state, 'success');
  });

  it('warns and still reports the result when the token cannot post statuses', async () => {
    const { services, calls } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
      diff: diffOf('src/a.ts', [4, 5]),
      statusError: new GitHubApiError('POST', '/statuses', 403, 'Resource not accessible by integration'),
    });

    const result = await runCoverageCheck(pullRequestContext(), services);

    assert.deepEqual(result, { failed: true });
    assert.equal(calls.warnings.length, 2);
    assert.equal(calls.summaries.length, 1);
  });

  it('fails when a status cannot be posted for another reason', async () => {
    const { services } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
      statusError: new GitHubApiError('POST', '/statuses', 500, 'boom'),
    });

    await assert.rejects(runCoverageCheck(pullRequestContext(), services), GitHubApiError);
  });
});

describe('runCoverageCheck on a push', () => {
  function pushContext(ref) {
    return pullRequestContext({ eventName: 'push', ref });
  }

  it('saves the merged lcov as the baseline on a project branch', async () => {
    const { services, calls } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
    });

    const result = await runCoverageCheck(pushContext('refs/heads/dev'), services);

    assert.deepEqual(result, { failed: false });
    assert.deepEqual(calls.uploads, [headLcov]);
    assert.deepEqual(calls.statuses, []);
  });

  it('does not save a baseline for other branches', async () => {
    const { services, calls } = fakeServices({
      files: { '.github/coverage.yml': config, 'coverage/lcov.info': headLcov },
    });

    await runCoverageCheck(pushContext('refs/heads/feature'), services);

    assert.deepEqual(calls.uploads, []);
    assert.equal(calls.summaries.length, 1);
  });

  it('uses project.branches instead of the default branch when set', async () => {
    const { services, calls } = fakeServices({
      files: {
        '.github/coverage.yml': coverageConfig({ branches: ['main'] }),
        'coverage/lcov.info': headLcov,
      },
    });

    await runCoverageCheck(pushContext('refs/heads/main'), services);

    assert.equal(calls.uploads.length, 1);
  });
});

describe('loadCoverageReport', () => {
  it('merges shards and prefixes each subproject lcov', () => {
    const files = {
      'shards/1/lcov.info': 'SF:src/a.ts\nDA:1,1\nDA:2,0\nend_of_record\n',
      'shards/2/lcov.info': 'SF:src/a.ts\nDA:2,3\nend_of_record\n',
      'packages/map-core/coverage/lcov.info': 'SF:src/map.ts\nDA:1,0\nend_of_record\n',
    };
    const findFiles = (pattern) =>
      pattern === 'shards/*/lcov.info' ? ['shards/1/lcov.info', 'shards/2/lcov.info'] : [pattern];

    const report = loadCoverageReport(
      {
        workspace,
        lcovInputs: [
          { pattern: 'shards/*/lcov.info', pathPrefix: '' },
          { pattern: 'packages/map-core/coverage/lcov.info', pathPrefix: 'packages/map-core/' },
        ],
      },
      { readFile: (filePath) => files[filePath], findFiles, sourceFileExists: () => true },
    );

    assert.deepEqual(plainReport(report), {
      'src/a.ts': { lines: { 1: 1, 2: 3 }, branches: {} },
      'packages/map-core/src/map.ts': { lines: { 1: 0 }, branches: {} },
    });
  });

  it('fails when an lcov pattern matches no file', () => {
    assert.throws(() =>
      loadCoverageReport(
        { workspace, lcovInputs: [{ pattern: 'missing/*/lcov.info', pathPrefix: '' }] },
        { readFile: () => '', findFiles: () => [], sourceFileExists: () => true },
      ),
    );
  });

  it('fails when no source path of an lcov file exists in the repository', () => {
    const lcov = 'SF:src/map.ts\nDA:1,1\nend_of_record\n';
    const repositoryFiles = new Set(['packages/map-core/src/map.ts']);

    assert.throws(() =>
      loadCoverageReport(
        { workspace, lcovInputs: [{ pattern: 'packages/map-core/coverage/lcov.info', pathPrefix: '' }] },
        {
          readFile: () => lcov,
          findFiles: (pattern) => [pattern],
          sourceFileExists: (filePath) => repositoryFiles.has(filePath),
        },
      ),
    );
  });
});

describe('parseLcovInputs', () => {
  it('reads one lcov path or glob per line with an optional path prefix', () => {
    assert.deepEqual(parseLcovInputs('attendee/coverage/lcov.info   attendee/\n\n  shards/*/lcov.info\n'), [
      { pattern: 'attendee/coverage/lcov.info', pathPrefix: 'attendee/' },
      { pattern: 'shards/*/lcov.info', pathPrefix: '' },
    ]);
  });

  it('rejects a line with more than a path and a prefix', () => {
    assert.throws(() => parseLcovInputs('a/lcov.info a/ extra'));
  });
});
