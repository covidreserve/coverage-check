import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { uploadArtifact } from '../src/artifact.js';

function runtimeToken(scope) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode({ scp: scope })}.signature`;
}

function fakeFetch(responses) {
  const requests = [];
  const fetch = async (url, options) => {
    requests.push({ url: String(url), method: options.method, headers: options.headers, body: options.body });
    return responses.shift();
  };
  return { fetch, requests };
}

const json = (value) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const resultsUrl = 'https://results.example/some/path';
const token = runtimeToken('Actions.GenericRead Actions.Results:run-backend:job-backend');

describe('uploadArtifact', () => {
  it('creates the artifact, uploads the file to the signed URL and finalizes it with size and hash', async () => {
    const { fetch, requests } = fakeFetch([
      json({ ok: true, signed_upload_url: 'https://blob.example/upload?sig=signed' }),
      new Response(null, { status: 201 }),
      json({ ok: true, artifact_id: '42' }),
    ]);
    const content = 'SF:a.ts\nDA:1,1\nend_of_record\n';
    const twirpHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const artifactId = await uploadArtifact({ name: 'coverage-baseline.lcov', content, runtimeToken: token, resultsUrl, fetch });

    assert.equal(artifactId, '42');
    assert.deepEqual(requests, [
      {
        url: 'https://results.example/twirp/github.actions.results.api.v1.ArtifactService/CreateArtifact',
        method: 'POST',
        headers: twirpHeaders,
        body: JSON.stringify({
          workflow_run_backend_id: 'run-backend',
          workflow_job_run_backend_id: 'job-backend',
          name: 'coverage-baseline.lcov',
          mime_type: 'text/plain',
          version: 7,
        }),
      },
      {
        url: 'https://blob.example/upload?sig=signed',
        method: 'PUT',
        headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'text/plain' },
        body: Buffer.from(content),
      },
      {
        url: 'https://results.example/twirp/github.actions.results.api.v1.ArtifactService/FinalizeArtifact',
        method: 'POST',
        headers: twirpHeaders,
        body: JSON.stringify({
          workflow_run_backend_id: 'run-backend',
          workflow_job_run_backend_id: 'job-backend',
          name: 'coverage-baseline.lcov',
          size: String(Buffer.byteLength(content)),
          hash: `sha256:${createHash('sha256').update(content).digest('hex')}`,
        }),
      },
    ]);
  });

  it('fails when the artifact service refuses to create the artifact', async () => {
    const { fetch, requests } = fakeFetch([json({ ok: false })]);

    await assert.rejects(uploadArtifact({ name: 'x.lcov', content: '', runtimeToken: token, resultsUrl, fetch }));
    assert.equal(requests.length, 1);
  });

  it('fails when the runtime token has no results scope', async () => {
    const { fetch, requests } = fakeFetch([]);

    await assert.rejects(
      uploadArtifact({ name: 'x.lcov', content: '', runtimeToken: runtimeToken('Actions.GenericRead'), resultsUrl, fetch }),
    );
    assert.equal(requests.length, 0);
  });
});
