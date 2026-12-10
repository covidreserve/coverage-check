import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BASELINE_ARTIFACT_NAME, findBaseline } from '../src/baseline.js';

function artifact(id, { runId, sha, branch = 'dev', expired = false }) {
  return { id, expired, workflow_run: { id: runId, head_sha: sha, head_branch: branch } };
}

/** Fake GitHub client serving artifact pages, run conclusions and artifact contents. */
function fakeGitHub({ pages, conclusions = {}, contents = {} }) {
  const requests = [];
  return {
    requests,
    async listArtifacts({ name, page, perPage }) {
      requests.push({ name, page, perPage });
      return pages[page - 1] ?? [];
    },
    async getWorkflowRun(runId) {
      return { id: runId, conclusion: conclusions[runId] ?? 'success' };
    },
    async downloadArtifact(artifactId) {
      return contents[artifactId];
    },
  };
}

describe('findBaseline', () => {
  it('uses the merge base when it has a baseline', async () => {
    const github = fakeGitHub({
      pages: [[artifact(2, { runId: 20, sha: 'older' }), artifact(1, { runId: 10, sha: 'merge-base' })]],
      contents: { 1: 'SF:a.ts\nend_of_record\n' },
    });

    const baseline = await findBaseline({ github, branch: 'dev', ancestors: ['merge-base', 'older'] });

    assert.deepEqual(baseline, { commit: 'merge-base', runId: 10, lcov: 'SF:a.ts\nend_of_record\n' });
  });

  it('falls back to the nearest ancestor with a successful run', async () => {
    const github = fakeGitHub({
      pages: [
        [
          artifact(1, { runId: 10, sha: 'merge-base' }),
          artifact(2, { runId: 20, sha: 'parent', branch: 'feature' }),
          artifact(3, { runId: 30, sha: 'parent', expired: true }),
          artifact(4, { runId: 40, sha: 'grandparent' }),
          artifact(5, { runId: 50, sha: 'great-grandparent' }),
        ],
      ],
      conclusions: { 10: 'failure' },
      contents: { 4: 'grandparent lcov' },
    });

    const baseline = await findBaseline({
      github,
      branch: 'dev',
      ancestors: ['merge-base', 'parent', 'grandparent', 'great-grandparent'],
    });

    assert.deepEqual(baseline, { commit: 'grandparent', runId: 40, lcov: 'grandparent lcov' });
  });

  it('returns null when no ancestor has a baseline', async () => {
    const github = fakeGitHub({ pages: [[artifact(1, { runId: 10, sha: 'unrelated' })]] });
    assert.equal(await findBaseline({ github, branch: 'dev', ancestors: ['merge-base'] }), null);
  });

  it('reads further pages only while pages are full', async () => {
    const fullPage = Array.from({ length: 100 }, (_, index) => artifact(index, { runId: index, sha: `sha-${index}` }));
    const github = fakeGitHub({ pages: [fullPage, [artifact(500, { runId: 500, sha: 'merge-base' })]], contents: { 500: 'lcov' } });

    const baseline = await findBaseline({ github, branch: 'dev', ancestors: ['merge-base'] });

    assert.equal(baseline.lcov, 'lcov');
    assert.deepEqual(github.requests, [
      { name: BASELINE_ARTIFACT_NAME, page: 1, perPage: 100 },
      { name: BASELINE_ARTIFACT_NAME, page: 2, perPage: 100 },
    ]);
  });
});
