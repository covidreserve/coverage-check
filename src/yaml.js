// ponytail: hand-written parser for the YAML subset .github/coverage.yml needs (block mappings,
// block sequences, one-line flow sequences, comments, quoted and plain scalars); bundle a full
// YAML parser if configs ever need anchors, multi-line strings or flow mappings.

export class YamlError extends Error {
  constructor(lineNumber, message) {
    super(`line ${lineNumber}: ${message}`);
    this.name = 'YamlError';
  }
}

export function parseYaml(text) {
  const lines = readContentLines(text);
  if (lines.length === 0) return {};
  const [value, next] = parseBlock(lines, 0, lines[0].indent);
  if (next < lines.length) throw new YamlError(lines[next].number, 'unexpected indentation');
  return value;
}

function parseBlock(lines, index, indent) {
  if (isSequenceItem(lines[index].content)) return parseSequence(lines, index, indent);
  return parseMapping(lines, index, indent);
}

// Key, then a colon, then an optional inline value: `target: 90`, `"paths":`.
// Group 1 is a double-quoted, single-quoted or plain key; group 2 is the inline value.
const MAPPING_ENTRY = /^("[^"]*"|'[^']*'|[^\s"'#-][^:]*?)\s*:(?:\s+(.*))?$/;

function parseMapping(lines, index, indent) {
  const mapping = {};
  let next = index;
  while (next < lines.length && lines[next].indent === indent) {
    const line = lines[next];
    const entry = MAPPING_ENTRY.exec(line.content);
    if (!entry) throw new YamlError(line.number, `expected "key: value", got "${line.content}"`);
    const key = parseScalar(entry[1], line.number);
    if (Object.hasOwn(mapping, key)) throw new YamlError(line.number, `duplicate key "${key}"`);
    next += 1;
    if (entry[2] !== undefined) {
      mapping[key] = parseInlineValue(entry[2], line.number);
      continue;
    }
    const nested = nestedBlockStart(lines, next, indent);
    if (nested === null) {
      mapping[key] = null;
      continue;
    }
    [mapping[key], next] = parseBlock(lines, next, nested);
  }
  rejectDeeperIndent(lines, next, indent);
  return [mapping, next];
}

// A key's block value is indented deeper, except a sequence, which YAML also allows at the key's own indent.
function nestedBlockStart(lines, index, indent) {
  if (index >= lines.length) return null;
  const line = lines[index];
  if (line.indent > indent) return line.indent;
  if (line.indent === indent && isSequenceItem(line.content)) return indent;
  return null;
}

function parseSequence(lines, index, indent) {
  const sequence = [];
  let next = index;
  while (next < lines.length && lines[next].indent === indent && isSequenceItem(lines[next].content)) {
    const line = lines[next];
    const item = line.content.slice(1).trim();
    if (item === '') throw new YamlError(line.number, 'nested blocks inside a sequence are not supported');
    if (MAPPING_ENTRY.test(item) && !isQuoted(item)) {
      throw new YamlError(line.number, 'mappings inside a sequence are not supported');
    }
    sequence.push(parseInlineValue(item, line.number));
    next += 1;
  }
  rejectDeeperIndent(lines, next, indent);
  return [sequence, next];
}

function rejectDeeperIndent(lines, index, indent) {
  if (index < lines.length && lines[index].indent > indent) {
    throw new YamlError(lines[index].number, 'unexpected indentation');
  }
}

function isSequenceItem(content) {
  return content === '-' || content.startsWith('- ');
}

function parseInlineValue(text, lineNumber) {
  if (text.startsWith('{')) throw new YamlError(lineNumber, 'flow mappings are not supported');
  if (!text.startsWith('[')) return parseScalar(text, lineNumber);
  if (!text.endsWith(']')) throw new YamlError(lineNumber, 'unterminated flow sequence');
  const items = splitFlowItems(text.slice(1, -1), lineNumber);
  return items.map((item) => parseInlineValue(item, lineNumber));
}

function splitFlowItems(text, lineNumber) {
  const items = [];
  let current = '';
  let quote = null;
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = null;
      current += char;
      continue;
    }
    if (char === '[' || char === '{') throw new YamlError(lineNumber, 'nested flow collections are not supported');
    if (char === ',') {
      items.push(current.trim());
      current = '';
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    current += char;
  }
  items.push(current.trim());
  if (items.at(-1) === '') items.pop();
  if (items.includes('')) throw new YamlError(lineNumber, 'empty item in flow sequence');
  return items;
}

// Plain YAML numbers: optional sign, digits with an optional fraction, or a bare fraction (`.5`).
const NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;

function parseScalar(text, lineNumber) {
  if (text.startsWith('"')) return parseDoubleQuoted(text, lineNumber);
  if (text.startsWith("'")) return parseSingleQuoted(text, lineNumber);
  if (text === '~' || text === 'null') return null;
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (NUMBER.test(text)) return Number(text);
  return text;
}

function parseDoubleQuoted(text, lineNumber) {
  if (text.length < 2 || !text.endsWith('"')) throw new YamlError(lineNumber, 'unterminated double-quoted string');
  // Backslash escapes: `\"`, `\\`, `\t`, `\n`; any other escaped character stands for itself.
  return text.slice(1, -1).replace(/\\(.)/g, (_, char) => ({ t: '\t', n: '\n' })[char] ?? char);
}

function parseSingleQuoted(text, lineNumber) {
  if (text.length < 2 || !text.endsWith("'")) throw new YamlError(lineNumber, 'unterminated single-quoted string');
  return text.slice(1, -1).replaceAll("''", "'");
}

function isQuoted(text) {
  return text.startsWith('"') || text.startsWith("'");
}

function readContentLines(text) {
  const lines = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const number = index + 1;
    const content = stripComment(raw).trimEnd();
    if (content.trim() === '') return;
    const indent = content.length - content.trimStart().length;
    if (content.slice(0, indent).includes('\t')) throw new YamlError(number, 'tabs are not allowed for indentation');
    if (content.trim() === '---') return;
    lines.push({ number, indent, content: content.trim() });
  });
  return lines;
}

// A `#` starts a comment at the line start or after whitespace, outside quotes. A quote only
// opens a string at the start of a token, so the apostrophe in `don't` stays plain text.
function stripComment(line) {
  let quote = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const startsToken = index === 0 || /[\s[,]/.test(line[index - 1]);
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if ((char === '"' || char === "'") && startsToken) quote = char;
    if (char === '#' && startsToken) return line.slice(0, index);
  }
  return line;
}
