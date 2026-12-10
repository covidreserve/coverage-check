import { appendFileSync, existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { uploadArtifact } from './artifact.js';
import { BASELINE_ARTIFACT_NAME } from './baseline.js';
import { createGit } from './git.js';
import { createGitHubClient } from './github.js';
import { parseLcovInputs, runCoverageCheck } from './run.js';

// Action entry point: reads the runner environment, runs the check, sets the step result.
const env = process.env;
const workspace = env.GITHUB_WORKSPACE ?? process.cwd();

try {
  const { failed } = await runCoverageCheck(readActionContext(), createRunnerServices());
  if (failed) process.exitCode = 1;
} catch (error) {
  logCommand('error', error.message);
  process.exitCode = 1;
}

function readActionContext() {
  return {
    workspace,
    eventName: env.GITHUB_EVENT_NAME,
    event: JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')),
    ref: env.GITHUB_REF ?? '',
    runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
    configPath: readInput('config'),
    lcovInputs: parseLcovInputs(readInput('lcov-files')),
  };
}

function createRunnerServices() {
  return {
    readFile: (filePath) => readFileSync(path.resolve(workspace, filePath), 'utf8'),
    findFiles: (pattern) => globSync(pattern, { cwd: workspace }).sort(),
    sourceFileExists: (filePath) => existsSync(path.resolve(workspace, filePath)),
    git: createGit(workspace),
    github: createGitHubClient({
      token: readInput('github-token'),
      apiUrl: env.GITHUB_API_URL,
      repository: env.GITHUB_REPOSITORY,
    }),
    uploadBaseline: (lcov) =>
      uploadArtifact({
        name: BASELINE_ARTIFACT_NAME,
        content: lcov,
        runtimeToken: env.ACTIONS_RUNTIME_TOKEN,
        resultsUrl: env.ACTIONS_RESULTS_URL,
      }),
    appendSummary: (markdown) => appendFileSync(env.GITHUB_STEP_SUMMARY, markdown),
    log: {
      info: (message) => console.log(message),
      warning: (message) => logCommand('warning', message),
      error: (message) => logCommand('error', message),
    },
  };
}

// The runner passes the input `lcov-files` as the environment variable INPUT_LCOV-FILES.
function readInput(name) {
  return (env[`INPUT_${name.toUpperCase()}`] ?? '').trim();
}

// Workflow command data must escape `%`, CR and LF.
function logCommand(level, message) {
  const data = message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::${level}::${data}`);
}
