import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { YamlError, parseYaml } from '../src/yaml.js';

describe('parseYaml', () => {
  it('reads nested mappings, block and flow sequences, comments and scalar types', () => {
    const text = [
      '# coverage requirements',
      'patch:',
      '  target: 85 # percent',
      '  threshold: 0.5',
      'project:',
      '  target: auto',
      '  paths: [src, "lib, shared", \'it\'\'s\']',
      '  branches:',
      '    - dev',
      'ignore:',
      '- "**/*.tsx"',
      "- 'cdk'",
      '- src/a#b.ts',
      'empty:',
      'flags: [true, false, null, ~]',
    ].join('\n');

    assert.deepEqual(parseYaml(text), {
      patch: { target: 85, threshold: 0.5 },
      project: { target: 'auto', paths: ['src', 'lib, shared', "it's"], branches: ['dev'] },
      ignore: ['**/*.tsx', 'cdk', 'src/a#b.ts'],
      empty: null,
      flags: [true, false, null, null],
    });
  });

  it('returns an empty mapping for a file with only comments', () => {
    assert.deepEqual(parseYaml('# nothing yet\n\n'), {});
  });

  it('keeps an apostrophe inside a plain value and still strips the comment after it', () => {
    assert.deepEqual(parseYaml("note: don't # comment"), { note: "don't" });
  });

  it('rejects duplicate keys', () => {
    assert.throws(() => parseYaml('patch:\n  target: 1\n  target: 2'), YamlError);
  });

  it('rejects inconsistent indentation', () => {
    assert.throws(() => parseYaml('patch:\n    target: 1\n  threshold: 2'), YamlError);
  });

  it('rejects flow mappings', () => {
    assert.throws(() => parseYaml('patch: {target: 90}'), YamlError);
  });

  it('rejects mappings inside sequences', () => {
    assert.throws(() => parseYaml('ignore:\n  - path: src'), YamlError);
  });

  it('rejects tab indentation', () => {
    assert.throws(() => parseYaml('patch:\n\ttarget: 1'), YamlError);
  });
});
