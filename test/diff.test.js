import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseChangedLines } from '../src/diff.js';

// Snippets of `git -c core.quotePath=false diff --unified=0 --find-renames --src-prefix=a/ --dst-prefix=b/` output.
const diffs = {
  newFile: [
    'diff --git a/added.ts b/added.ts',
    'new file mode 100644',
    'index 0000000..07f33c4',
    '--- /dev/null',
    '+++ b/added.ts',
    '@@ -0,0 +1,2 @@',
    '+new',
    '+file',
  ],
  deletedFile: [
    'diff --git a/gone.txt b/gone.txt',
    'deleted file mode 100644',
    'index b77b4eb..0000000',
    '--- a/gone.txt',
    '+++ /dev/null',
    '@@ -1,2 +0,0 @@',
    '-x',
    '-y',
  ],
  modifiedFile: [
    'diff --git a/keep.txt b/keep.txt',
    'index 92dfa21..f6b3878 100644',
    '--- a/keep.txt',
    '+++ b/keep.txt',
    '@@ -2 +2 @@ a',
    '-b',
    '+B',
    '@@ -10,0 +11 @@ j',
    '+k',
    '\\ No newline at end of file',
  ],
  renameWithEdit: [
    'diff --git a/old-name.ts b/new name.ts',
    'similarity index 84%',
    'rename from old-name.ts',
    'rename to new name.ts',
    'index f00c965..99ea138 100644',
    '--- a/old-name.ts',
    '+++ b/new name.ts\t',
    '@@ -2,0 +3 @@',
    '+TWO',
  ],
  pureRename: [
    'diff --git a/moved.ts b/renamed.ts',
    'similarity index 100%',
    'rename from moved.ts',
    'rename to renamed.ts',
  ],
  quotedPath: [
    'diff --git "a/say \\"hi\\".ts" "b/say \\"hi\\".ts"',
    'index bca70f3..8a08eba 100644',
    '--- "a/say \\"hi\\".ts"\t',
    '+++ "b/say \\"hi\\".ts"\t',
    '@@ -1,0 +2 @@ q',
    '+r',
  ],
  contentLooksLikeHeaders: [
    'diff --git a/q.sql b/q.sql',
    'index d5ce2f2..f71c611 100644',
    '--- a/q.sql',
    '+++ b/q.sql',
    '@@ -1 +1,2 @@',
    '-sql',
    '+-- comment',
    '+++ plus',
  ],
};

function changedLinesOf(...snippets) {
  return parseChangedLines(snippets.flat().join('\n'));
}

describe('parseChangedLines', () => {
  it('lists every line of a new file', () => {
    assert.deepEqual(changedLinesOf(diffs.newFile), new Map([['added.ts', [1, 2]]]));
  });

  it('lists nothing for a deleted file', () => {
    assert.deepEqual(changedLinesOf(diffs.deletedFile), new Map());
  });

  it('lists the new-side lines of each hunk and skips the no-newline marker', () => {
    assert.deepEqual(changedLinesOf(diffs.modifiedFile), new Map([['keep.txt', [2, 11]]]));
  });

  it('lists a renamed file with edits under its new path', () => {
    assert.deepEqual(changedLinesOf(diffs.renameWithEdit), new Map([['new name.ts', [3]]]));
  });

  it('lists nothing for a rename without edits', () => {
    assert.deepEqual(changedLinesOf(diffs.pureRename), new Map());
  });

  it('unquotes paths git quotes', () => {
    assert.deepEqual(changedLinesOf(diffs.quotedPath), new Map([['say "hi".ts', [2]]]));
  });

  it('treats hunk lines that start like file headers as content', () => {
    assert.deepEqual(
      changedLinesOf(diffs.contentLooksLikeHeaders, diffs.newFile),
      new Map([
        ['q.sql', [1, 2]],
        ['added.ts', [1, 2]],
      ]),
    );
  });

  it('keeps files apart across a whole diff', () => {
    assert.deepEqual(
      changedLinesOf(diffs.pureRename, diffs.modifiedFile, diffs.deletedFile, diffs.newFile),
      new Map([
        ['keep.txt', [2, 11]],
        ['added.ts', [1, 2]],
      ]),
    );
  });
});
