export class GitHubApiError extends Error {
  constructor(method, path, status, body) {
    super(`GitHub API ${method} ${path} returned ${status}: ${body.slice(0, 200)}`);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

/** REST calls the action makes with the job's GITHUB_TOKEN. */
export function createGitHubClient({ token, apiUrl, repository, fetch = globalThis.fetch }) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };

  async function request(method, path, body) {
    const response = await fetch(`${apiUrl}${path}`, {
      method,
      headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    if (!response.ok && !isRedirect(response.status)) {
      throw new GitHubApiError(method, path, response.status, await response.text());
    }
    return response;
  }

  return {
    async setCommitStatus(sha, { context, state, description, targetUrl }) {
      await request('POST', `/repos/${repository}/statuses/${sha}`, {
        context,
        state,
        description,
        target_url: targetUrl,
      });
    },

    async listArtifacts({ name, page, perPage }) {
      const query = new URLSearchParams({ name, per_page: String(perPage), page: String(page) });
      const response = await request('GET', `/repos/${repository}/actions/artifacts?${query}`);
      return (await response.json()).artifacts;
    },

    async getWorkflowRun(runId) {
      const response = await request('GET', `/repos/${repository}/actions/runs/${runId}`);
      return response.json();
    },

    // The API answers with a redirect to signed blob storage; follow it without the token.
    async downloadArtifact(artifactId) {
      const path = `/repos/${repository}/actions/artifacts/${artifactId}/zip`;
      const redirect = await request('GET', path);
      const location = redirect.headers.get('location');
      if (!isRedirect(redirect.status) || !location) {
        throw new GitHubApiError('GET', path, redirect.status, 'expected a redirect to the artifact download');
      }
      const download = await fetch(location);
      if (!download.ok) throw new GitHubApiError('GET', 'artifact download', download.status, await download.text());
      return download.text();
    },
  };
}

function isRedirect(status) {
  return status === 302 || status === 307;
}
