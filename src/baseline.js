export const BASELINE_ARTIFACT_NAME = 'coverage-baseline.lcov';

// ponytail: scans the newest 500 baseline artifacts; page further if busy repos lose their merge base's baseline.
const MAX_ARTIFACT_PAGES = 5;
const ARTIFACTS_PER_PAGE = 100;

/**
 * Finds the base coverage for a pull request: the baseline artifact of the nearest commit in
 * `ancestors` (merge base first, then its first-parent ancestors) whose push run on `branch`
 * succeeded. Returns { commit, runId, lcov } or null when no such baseline exists yet.
 */
export async function findBaseline({ github, branch, ancestors }) {
  const artifactsByCommit = await listBaselineArtifacts(github, branch);
  for (const commit of ancestors) {
    for (const artifact of artifactsByCommit.get(commit) ?? []) {
      const run = await github.getWorkflowRun(artifact.workflow_run.id);
      if (run.conclusion !== 'success') continue;
      return { commit, runId: run.id, lcov: await github.downloadArtifact(artifact.id) };
    }
  }
  return null;
}

async function listBaselineArtifacts(github, branch) {
  const artifactsByCommit = new Map();
  for (let page = 1; page <= MAX_ARTIFACT_PAGES; page += 1) {
    const artifacts = await github.listArtifacts({ name: BASELINE_ARTIFACT_NAME, page, perPage: ARTIFACTS_PER_PAGE });
    for (const artifact of artifacts) {
      if (artifact.expired || artifact.workflow_run?.head_branch !== branch) continue;
      const commit = artifact.workflow_run.head_sha;
      artifactsByCommit.set(commit, [...(artifactsByCommit.get(commit) ?? []), artifact]);
    }
    if (artifacts.length < ARTIFACTS_PER_PAGE) break;
  }
  return artifactsByCommit;
}
