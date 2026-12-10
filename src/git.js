import { execFileSync } from 'node:child_process';

/** Git queries against the checked-out repository; the checkout needs full history (`fetch-depth: 0`). */
export function createGit(workspace) {
  const git = (args) =>
    execFileSync('git', args, { cwd: workspace, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 }).trim();
  return {
    mergeBase: (ref) => git(['merge-base', ref, 'HEAD']),

    // Fixed prefixes and no external tools, whatever the runner's git config says.
    changedLinesDiff: (mergeBase) =>
      git([
        '-c',
        'core.quotePath=false',
        'diff',
        '--unified=0',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--no-relative',
        '--find-renames',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        mergeBase,
        'HEAD',
      ]),

    firstParentAncestors: (commit, limit) =>
      git(['rev-list', '--first-parent', `--max-count=${limit}`, commit]).split('\n'),
  };
}
