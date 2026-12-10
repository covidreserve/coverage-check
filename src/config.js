import { parseYaml } from './yaml.js';

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Reads `.github/coverage.yml`:
 *   patch:   { target: <percent>, threshold: <percent> }
 *   project: { target: auto | <percent>, threshold: <percent>, paths: [..], branches: [..] }
 *   ignore:  [globs]
 */
export function parseCoverageConfig(text) {
  const document = parseYaml(text) ?? {};
  requireMapping(document, 'the config');
  rejectUnknownKeys(document, ['patch', 'project', 'ignore'], 'the config');
  return {
    patch: readPatchRequirement(document.patch),
    project: readProjectRequirement(document.project),
    ignore: readStringList(document.ignore, 'ignore'),
  };
}

function readPatchRequirement(section) {
  requireMapping(section, 'patch');
  rejectUnknownKeys(section, ['target', 'threshold'], 'patch');
  return {
    target: readPercent(section.target, 'patch.target'),
    threshold: readThreshold(section.threshold, 'patch.threshold'),
  };
}

function readProjectRequirement(section) {
  requireMapping(section, 'project');
  rejectUnknownKeys(section, ['target', 'threshold', 'paths', 'branches'], 'project');
  return {
    target: section.target === 'auto' ? 'auto' : readPercent(section.target, 'project.target'),
    threshold: readThreshold(section.threshold, 'project.threshold'),
    paths: readStringList(section.paths, 'project.paths'),
    branches: readStringList(section.branches, 'project.branches'),
  };
}

function readThreshold(value, name) {
  if (value === undefined || value === null) return 0;
  return readPercent(value, name);
}

function readPercent(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new ConfigError(`${name} must be a number from 0 to 100`);
  }
  return value;
}

function readStringList(value, name) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item === '')) {
    throw new ConfigError(`${name} must be a list of non-empty strings`);
  }
  return value;
}

function requireMapping(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError(`${name} must be a mapping`);
  }
}

function rejectUnknownKeys(mapping, allowedKeys, name) {
  const unknownKeys = Object.keys(mapping).filter((key) => !allowedKeys.includes(key));
  if (unknownKeys.length > 0) {
    throw new ConfigError(`${name} has unknown keys: ${unknownKeys.join(', ')}`);
  }
}
