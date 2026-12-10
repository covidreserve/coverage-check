import { findBaseline } from './baseline.js';
import { parseCoverageConfig } from './config.js';
import { countReportLines, coverageHundredths, selectFiles } from './coverage.js';
import { parseChangedLines } from './diff.js';
import { evaluatePatchCoverage, evaluateProjectCoverage, projectNotEvaluated } from './evaluation.js';
import { formatLcov, mergeReports, parseLcov } from './lcov.js';
import { formatPullRequestSummary, formatBranchSummary } from './summary.js';

const MAX_BASELINE_ANCESTORS = 100;

/**
 * Runs the coverage check for one workflow event.
 * Pull requests: post coverage/patch and coverage/project statuses on the head commit and fail when patch fails.
 * Pushes to a project branch: save the merged lcov as the baseline later pull requests compare with.
 *
 * `context`: { workspace, eventName, event, ref, runUrl, configPath, lcovInputs: [{ pattern, pathPrefix }] }
 * `services`: { readFile, findFiles, sourceFileExists, git, github, uploadBaseline, appendSummary, log }
 * Returns { failed }.
 */
export async function runCoverageCheck(context, services) {
  const config = parseCoverageConfig(services.readFile(context.configPath));
  const report = loadCoverageReport(context, services);
  if (context.eventName === 'pull_request') return checkPullRequest(context, services, config, report);
  return recordBranchCoverage(context, services, config, report);
}

/**
 * Parses every lcov file the inputs name and merges them into one repository-relative report.
 * An lcov file whose source paths name no file of the repository has a wrong path prefix: without
 * this check no changed line would match and the patch status would pass unseen.
 */
export function loadCoverageReport({ workspace, lcovInputs }, { readFile, findFiles, sourceFileExists }) {
  const reports = lcovInputs.flatMap(({ pattern, pathPrefix }) => {
    const lcovPaths = findFiles(pattern);
    if (lcovPaths.length === 0) throw new Error(`no lcov file matches "${pattern}"`);
    return lcovPaths.map((lcovPath) => {
      const report = parseLcov(readFile(lcovPath), { pathPrefix, workspace });
      requireRepositorySources(lcovPath, report, sourceFileExists);
      return report;
    });
  });
  return mergeReports(reports);
}

/**
 * Reads the multi-line `lcov-files` input: one lcov path or glob per line, optionally followed
 * by the path prefix that makes its source paths repository-relative.
 */
export function parseLcovInputs(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const [pattern, pathPrefix = '', ...extra] = line.split(/\s+/);
      if (extra.length > 0) throw new Error(`lcov-files line "${line}" must be "<lcov path or glob> [<path prefix>]"`);
      return { pattern, pathPrefix };
    });
}

async function checkPullRequest(context, services, config, report) {
  const pullRequest = context.event.pull_request;
  const baseBranch = pullRequest.base.ref;
  const mergeBase = services.git.mergeBase(`origin/${baseBranch}`);
  const changedLines = parseChangedLines(services.git.changedLinesDiff(mergeBase));

  const patch = evaluatePatchCoverage({ report, changedLines, requirement: config.patch, ignore: config.ignore });
  const project = projectBranches(config, context).includes(baseBranch)
    ? evaluateProjectCoverage({
        headReport: report,
        baseReport: await loadBaselineReport(context, services, baseBranch, mergeBase),
        requirement: config.project,
        ignore: config.ignore,
      })
    : projectNotEvaluated();

  await publishStatus(context, services, pullRequest.head.sha, 'coverage/patch', patch);
  await publishStatus(context, services, pullRequest.head.sha, 'coverage/project', project);
  services.appendSummary(formatPullRequestSummary({ patch, project }));
  if (patch.state === 'failure') services.log.error(`coverage/patch failed: ${patch.description}`);
  return { failed: patch.state === 'failure' };
}

async function recordBranchCoverage(context, services, config, report) {
  const branch = context.ref.replace(/^refs\/heads\//, '');
  const baselineRecorded = context.eventName === 'push' && projectBranches(config, context).includes(branch);
  if (baselineRecorded) await services.uploadBaseline(formatLcov(report));
  const scope = { paths: config.project.paths, ignore: config.ignore };
  const projectCoverage = coverageHundredths(countReportLines(selectFiles(report, scope)));
  services.appendSummary(formatBranchSummary({ projectCoverage, baselineRecorded }));
  return { failed: false };
}

async function loadBaselineReport(context, services, baseBranch, mergeBase) {
  const ancestors = services.git.firstParentAncestors(mergeBase, MAX_BASELINE_ANCESTORS);
  const baseline = await findBaseline({ github: services.github, branch: baseBranch, ancestors });
  if (!baseline) {
    services.log.info(`No coverage baseline found for ${baseBranch} at or before ${mergeBase}`);
    return null;
  }
  services.log.info(`Comparing with the coverage baseline of ${baseline.commit} (run ${baseline.runId})`);
  return parseLcov(baseline.lcov, { workspace: context.workspace });
}

function requireRepositorySources(lcovPath, report, sourceFileExists) {
  const sourcePaths = [...report.keys()];
  if (sourcePaths.length === 0 || sourcePaths.some(sourceFileExists)) return;
  throw new Error(
    `no source file listed in ${lcovPath} exists in the repository (first: ${sourcePaths[0]}); check its path prefix in lcov-files`,
  );
}

function projectBranches(config, context) {
  if (config.project.branches.length > 0) return config.project.branches;
  return [context.event.repository.default_branch];
}

// A token without `statuses: write` (fork pull requests) cannot post; the job result still shows the outcome.
async function publishStatus(context, services, sha, statusContext, result) {
  try {
    await services.github.setCommitStatus(sha, {
      context: statusContext,
      state: result.state,
      description: result.description,
      targetUrl: context.runUrl,
    });
  } catch (error) {
    if (error.status !== 403) throw error;
    services.log.warning(`Could not post ${statusContext}: the token lacks statuses: write`);
  }
}
