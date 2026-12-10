# coverage-check

A GitHub Action that checks line coverage from the lcov reports your tests already write, with the thresholds in `.github/coverage.yml`. It replaces the hosted Codecov service.

On a pull request it:

- posts the commit status `coverage/patch`: coverage of the lines the pull request adds or changes;
- posts the commit status `coverage/project`: coverage of the whole project, compared with the base branch;
- writes a job summary with both results and, per changed file, the covered share and the missed and partial line numbers;
- fails the step when `coverage/patch` fails. A failing `coverage/project` only sets its status.

On a push to a project branch (the default branch unless `project.branches` says otherwise) it saves the merged lcov as the artifact `coverage-baseline.lcov`. Later pull requests compare their project coverage with it.

The action is plain JavaScript on the Node 24 runtime with no dependencies: nothing is installed when it runs.

## Usage

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [dev]

permissions:
  contents: read
  actions: read     # find and download the base branch's coverage baseline
  statuses: write   # post coverage/patch and coverage/project

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0   # the merge base and its ancestors must be in the checkout
      # ... install dependencies ...
      - name: Unit tests
        run: pnpm run test --coverage
      - name: Coverage
        uses: covidreserve/coverage-check@<full commit SHA> # v1
        with:
          lcov-files: coverage/lcov.info
```

Pin the action by full commit SHA with a `# v1` comment.

### Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `lcov-files` | required | One lcov path or glob per line, optionally followed by a path prefix (see below). Every line must match at least one file, and each lcov file must name at least one source file that exists in the repository (a wrong prefix fails the step instead of silently matching no changed line). |
| `config` | `.github/coverage.yml` | Path of the coverage config. |
| `github-token` | `${{ github.token }}` | Token for the commit statuses and the baseline artifacts. |

### Several lcov files with path prefixes

When a subproject writes its own lcov, its source paths are relative to that subproject. Put the subproject path after the lcov path so the action can match them to the pull request's changes:

```yaml
      - name: Coverage
        uses: covidreserve/coverage-check@<full commit SHA> # v1
        with:
          lcov-files: |
            attendee/coverage/lcov.info attendee/
            packages/map-core/coverage/lcov.info packages/map-core/
```

Absolute source paths in an lcov file are made relative to the workspace and ignore the prefix.

### Test shards

Each shard uploads its lcov as an artifact; a fan-in job downloads them all and runs the action once. Records for the same file are merged: line hits are summed and branches are combined.

```yaml
jobs:
  unit-test-shards:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        shard: [1, 2, 3, 4, 5, 6, 7, 8]
    steps:
      - uses: actions/checkout@v4
      # ... install dependencies ...
      - run: pnpm vitest run --coverage --shard=${{ matrix.shard }}/8
      - uses: actions/upload-artifact@v4
        with:
          name: coverage-shard-${{ matrix.shard }}
          path: coverage/lcov.info
          if-no-files-found: error

  coverage:
    needs: unit-test-shards
    runs-on: ubuntu-latest
    permissions:
      contents: read
      actions: read
      statuses: write
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/download-artifact@v4
        with:
          pattern: coverage-shard-*
          path: coverage-shards   # one directory per shard: coverage-shards/coverage-shard-1/lcov.info
      - name: Coverage
        uses: covidreserve/coverage-check@<full commit SHA> # v1
        with:
          lcov-files: coverage-shards/*/lcov.info
```

## Config

`.github/coverage.yml`:

```yaml
patch:
  target: 90      # percent of changed lines that must be covered
  threshold: 5    # allowed shortfall: passes at 85% and above
project:
  target: auto    # auto = the base commit's coverage, or a percent such as 90
  threshold: 1    # allowed drop below the target
  paths:          # files counted for project coverage; all files when omitted
    - src
  branches:       # branches the project status is evaluated for; the default branch when omitted
    - dev
ignore:           # files left out of both statuses
  - "**/*.tsx"
  - cdk
```

`patch.target` and `project.target` are required; thresholds default to 0. Percents are plain numbers (`90`, not `90%`). Unknown keys are errors.

Path patterns in `paths` and `ignore` match repository-relative paths. `*` and `?` match within one directory, `**` matches across directories, and a pattern that matches a directory matches everything below it, so `cdk` and `src/e2e/**` both leave out whole directories.

The parser reads the YAML this schema needs: mappings, block lists, one-line `[a, b]` lists, quoted and plain values and comments. Anchors, multi-line strings and `{ }` mappings are rejected with the line number.

## How coverage is computed

The rules follow Codecov's lcov processing, so thresholds carry over unchanged:

- A line with branch data (`BRDA`) is a hit when all its branches were taken, a miss when none were, and partial otherwise. Any other line in the lcov (`DA`) is a hit when it ran and a miss when it did not.
- Coverage = hits / (hits + misses + partials), with two decimals, rounded down.
- **Patch**: the lines `git diff <merge base> HEAD` adds or changes that the lcov lists and `ignore` does not match. It passes when coverage ≥ target − threshold. A pull request without such lines passes with "No coverable lines changed".
- **Project**: all lcov files under `paths`, without ignored files. With `target: auto` it passes when coverage ≥ base coverage − threshold, where the base coverage comes from the `coverage-baseline.lcov` artifact of the merge base, or of its nearest first-parent ancestor whose push run succeeded and still has the artifact. Without such a baseline it passes with "no baseline yet". With a numeric target it passes when coverage ≥ target − threshold.
- The project status is only evaluated for pull requests into a project branch; elsewhere it passes with "Not evaluated on this branch".

Known differences from Codecov: Codecov drops branch data for `.js` files and for line 1 of `.ts` files; this action uses it. Codecov matches `branches` against the pull request's head branch, so it never set a project status on pull requests from feature branches; this action matches the branch the pull request targets. Baselines expire with the repository's artifact retention (90 days by default).

## Permissions, Dependabot and forks

The job needs `statuses: write` and `actions: read`. Pull requests opened by Dependabot get a read-only `GITHUB_TOKEN` unless the workflow declares `permissions`; with the block above they get these permissions too ([GitHub docs](https://docs.github.com/en/code-security/dependabot/troubleshooting-dependabot/troubleshooting-dependabot-on-github-actions#changing-github_token-permissions)). Pull requests from forks always get a read-only token: the action then logs a warning instead of posting statuses, and the step result still shows whether patch coverage passed.

## Development

```sh
npm test   # Node 24, no dependencies to install
```
