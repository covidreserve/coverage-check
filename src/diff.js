/**
 * Reads the lines a change added or modified from `git diff --unified=0` output.
 * Returns repository path -> ascending line numbers on the new side. Deleted files and pure
 * renames contribute nothing; a renamed file with edits is listed under its new path.
 */
export function parseChangedLines(diffText) {
  const changedLines = new Map();
  let currentPath = null;
  let remainingHunkLines = 0;
  for (const line of diffText.split('\n')) {
    if (remainingHunkLines > 0) {
      // `\ No newline at end of file` annotates the previous line and is not part of the hunk count.
      if (!line.startsWith('\\')) remainingHunkLines -= 1;
      continue;
    }
    if (line.startsWith('diff --git ')) {
      currentPath = null;
    } else if (line.startsWith('+++ ')) {
      currentPath = readNewPath(line.slice(4));
    } else if (line.startsWith('@@ ')) {
      const hunk = readHunkHeader(line);
      remainingHunkLines = hunk.oldCount + hunk.newCount;
      if (currentPath !== null) addLineRange(changedLines, currentPath, hunk.newStart, hunk.newCount);
    }
  }
  return changedLines;
}

// `@@ -<oldStart>[,<oldCount>] +<newStart>[,<newCount>] @@`; an omitted count means 1.
const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function readHunkHeader(line) {
  const match = HUNK_HEADER.exec(line);
  if (!match) throw new Error(`malformed diff hunk header: ${line}`);
  return {
    oldCount: match[1] === undefined ? 1 : Number(match[1]),
    newStart: Number(match[2]),
    newCount: match[3] === undefined ? 1 : Number(match[3]),
  };
}

function addLineRange(changedLines, filePath, start, count) {
  const lineNumbers = changedLines.get(filePath) ?? [];
  for (let offset = 0; offset < count; offset += 1) lineNumbers.push(start + offset);
  changedLines.set(filePath, lineNumbers);
}

function readNewPath(pathText) {
  const unquoted = pathText.startsWith('"') ? unquoteGitPath(pathText) : pathText.trimEnd();
  if (unquoted === '/dev/null') return null;
  if (!unquoted.startsWith('b/')) throw new Error(`unexpected diff path prefix: ${pathText}`);
  return unquoted.slice(2);
}

// Git wraps paths with special characters in double quotes and C-style escapes (`\"`, `\\`, `\t`, `\n`).
function unquoteGitPath(quoted) {
  return quoted.trimEnd().slice(1, -1).replace(/\\(.)/g, (_, char) => ({ t: '\t', n: '\n' })[char] ?? char);
}
