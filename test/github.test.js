import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GitHubApiError, createGitHubClient } from '../src/github.js';

/** Fake fetch answering each request with the next queued response and recording what was sent. */
function fakeFetch(responses) {
  const requests = [];
  const fetch = async (url, options = {}) => {
    requests.push({ url: String(url), method: options.method ?? 'GET', headers: options.headers, body: options.body });
    return responses.shift();
  };
  return { fetch, requests };
}

const apiUrl = 'https://api.github.com';
const repository = 'acme/app';

describe('createGitHubClient', () => {
  it('posts a commit status with the token', async () => {
    const { fetch, requests } = fakeFetch([new Response('{}', { status: 201 })]);
    const github = createGitHubClient({ token: 'job-token', apiUrl, repository, fetch });

    await github.setCommitStatus('abc123', {
      context: 'coverage/patch',
      state: 'failure',
      description: '80.00% of 10 changed lines covered (required 85.00%)',
      targetUrl: 'https://github.com/acme/app/actions/runs/7',
    });

    assert.deepEqual(requests, [
      {
        url: 'https://api.github.com/repos/acme/app/statuses/abc123',
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer job-token',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          context: 'coverage/patch',
          state: 'failure',
          description: '80.00% of 10 changed lines covered (required 85.00%)',
          target_url: 'https://github.com/acme/app/actions/runs/7',
        }),
      },
    ]);
  });

  it('downloads an artifact from the redirect target without sending the token there', async () => {
    const blobUrl = 'https://blob.example/artifact?sig=signed';
    const { fetch, requests } = fakeFetch([
      new Response(null, { status: 302, headers: { location: blobUrl } }),
      new Response('SF:a.ts\nend_of_record\n'),
    ]);
    const github = createGitHubClient({ token: 'job-token', apiUrl, repository, fetch });

    const lcov = await github.downloadArtifact(42);

    assert.equal(lcov, 'SF:a.ts\nend_of_record\n');
    assert.equal(requests[0].url, 'https://api.github.com/repos/acme/app/actions/artifacts/42/zip');
    assert.deepEqual(requests[1], { url: blobUrl, method: 'GET', headers: undefined, body: undefined });
  });

  it('raises the HTTP status of a failed request', async () => {
    const { fetch } = fakeFetch([new Response('{"message":"Resource not accessible by integration"}', { status: 403 })]);
    const github = createGitHubClient({ token: 'read-only', apiUrl, repository, fetch });

    await assert.rejects(
      github.setCommitStatus('abc123', { context: 'coverage/patch', state: 'success', description: '', targetUrl: '' }),
      (error) => error instanceof GitHubApiError && error.status === 403,
    );
  });
});
