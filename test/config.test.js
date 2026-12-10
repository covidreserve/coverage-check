import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigError, parseCoverageConfig } from '../src/config.js';

describe('parseCoverageConfig', () => {
  it('reads patch, project and ignore', () => {
    const text = [
      'patch:',
      '  target: 85',
      '  threshold: 5',
      'project:',
      '  target: auto',
      '  threshold: 1',
      '  paths: [src]',
      '  branches: [dev]',
      'ignore:',
      '  - "**/*.tsx"',
    ].join('\n');

    assert.deepEqual(parseCoverageConfig(text), {
      patch: { target: 85, threshold: 5 },
      project: { target: 'auto', threshold: 1, paths: ['src'], branches: ['dev'] },
      ignore: ['**/*.tsx'],
    });
  });

  it('defaults thresholds to zero and lists to empty', () => {
    assert.deepEqual(parseCoverageConfig('patch:\n  target: 90\nproject:\n  target: 90'), {
      patch: { target: 90, threshold: 0 },
      project: { target: 90, threshold: 0, paths: [], branches: [] },
      ignore: [],
    });
  });

  it('rejects Codecov keys it does not support', () => {
    assert.throws(
      () => parseCoverageConfig('coverage:\n  precision: 2\npatch:\n  target: 90\nproject:\n  target: auto'),
      ConfigError,
    );
  });

  it('rejects a percent written as a string', () => {
    assert.throws(() => parseCoverageConfig('patch:\n  target: 90%\nproject:\n  target: auto'), ConfigError);
  });

  it('rejects auto as a patch target', () => {
    assert.throws(() => parseCoverageConfig('patch:\n  target: auto\nproject:\n  target: auto'), ConfigError);
  });

  it('rejects a percent above 100', () => {
    assert.throws(() => parseCoverageConfig('patch:\n  target: 101\nproject:\n  target: auto'), ConfigError);
  });

  it('requires both patch and project', () => {
    assert.throws(() => parseCoverageConfig('patch:\n  target: 90'), ConfigError);
  });

  it('rejects ignore given as a single string', () => {
    assert.throws(
      () => parseCoverageConfig('patch:\n  target: 90\nproject:\n  target: auto\nignore: cdk'),
      ConfigError,
    );
  });
});
