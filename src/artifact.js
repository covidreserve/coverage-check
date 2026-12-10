import { createHash } from 'node:crypto';

const ARTIFACT_SERVICE = 'github.actions.results.api.v1.ArtifactService';

/**
 * Uploads `content` as a single-file, unzipped artifact of the current job through the Actions
 * results service, the same protocol @actions/artifact uses (artifact version 7 = raw file).
 * `runtimeToken` and `resultsUrl` are the ACTIONS_RUNTIME_TOKEN and ACTIONS_RESULTS_URL the
 * runner gives JavaScript actions.
 * ponytail: one attempt per request; add retries if transient upload failures show up in CI.
 */
export async function uploadArtifact({ name, content, runtimeToken, resultsUrl, fetch = globalThis.fetch }) {
  const job = readJobBackendIds(runtimeToken);
  const callService = (method, body) => callArtifactService({ method, body, runtimeToken, resultsUrl, fetch });

  const created = await callService('CreateArtifact', { ...job, name, mime_type: 'text/plain', version: 7 });
  const bytes = Buffer.from(content, 'utf8');
  const upload = await fetch(created.signed_upload_url, {
    method: 'PUT',
    headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'text/plain' },
    body: bytes,
  });
  if (!upload.ok) throw new Error(`artifact blob upload returned ${upload.status}`);

  const finalized = await callService('FinalizeArtifact', {
    ...job,
    name,
    size: String(bytes.length),
    hash: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
  });
  return finalized.artifact_id;
}

async function callArtifactService({ method, body, runtimeToken, resultsUrl, fetch }) {
  const url = new URL(`/twirp/${ARTIFACT_SERVICE}/${method}`, resultsUrl);
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${runtimeToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    throw new Error(`artifact service ${method} failed with ${response.status}${result.msg ? `: ${result.msg}` : ''}`);
  }
  return result;
}

/**
 * The runtime token is a JWT whose `scp` claim holds `Actions.Results:<run backend id>:<job backend id>`.
 */
function readJobBackendIds(runtimeToken) {
  const payload = JSON.parse(Buffer.from(runtimeToken.split('.')[1] ?? '', 'base64url').toString('utf8') || '{}');
  const scope = String(payload.scp ?? '')
    .split(' ')
    .map((entry) => entry.split(':'))
    .find((parts) => parts[0] === 'Actions.Results' && parts.length === 3);
  if (!scope) throw new Error('ACTIONS_RUNTIME_TOKEN has no Actions.Results scope');
  return { workflow_run_backend_id: scope[1], workflow_job_run_backend_id: scope[2] };
}
