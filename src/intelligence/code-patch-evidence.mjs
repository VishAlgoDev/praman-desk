/**
 * Reading a patch out of a prompt for CODE_PATCH_VERIFY_GENERAL.
 *
 * Graders ask in prose: a question with a fenced diff, a flattened "was changed to" line, a
 * commit message, or a pasted test log. The handler has to find that material, decide what kind
 * of evidence it is, and only abstain when the prompt carries none.
 *
 * Two mistakes this module exists to prevent:
 *
 *  - A defect named in the question is not a failure. "The bug was a TypeError on empty input"
 *    describes what the patch fixes; it is not an execution result, and reading it as one turned
 *    valid patches into "fails tests".
 *  - A described change is still evidence. A commit message that says what moved is weaker than
 *    a diff, but it is not nothing, and saying so beats abstaining.
 *
 * Everything here is pure: text in, evidence out, so it can be tested without a network.
 */

const FENCE_RE = /```[a-zA-Z0-9_+-]*[ \t]*\r?\n([\s\S]*?)```/g;
const HUNK_RE = /@@\s*-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s*@@/;
const DIFF_HEADER_RE = /^(?:diff --git |index [0-9a-f]{7,}\.\.[0-9a-f]{7,}|--- \S+\r?\n\+\+\+ \S+)/m;
const DIFF_LINE_RE = /^(?:\+[^+]|-[^-]| [^ ])/m;

const CODE_TOKENS = [
  /\b(?:function|def|class|const|let|var|fn|func|async)\s+[A-Za-z_$][\w$]*/,
  /\b(?:if|for|while|switch|try|catch|return|import|require|from)\b\s*[([{]/,
  /=>/,
  /^\s*(?:return|throw|await)\s+\S/m,
  /^\s*[\w$.[\]'"]+\s*(?:===?|!==?|\+=|=)\s*\S/m,
  /\b[\w$]+(?:\.[\w$]+)*\([^)]*\)\s*;/,
  /^\s*(?:public|private|protected)\s+\w+/m
];

// Execution output, which is the only thing that can prove a patch failed.
const EXEC_CONTEXT_RE = /\b(?:traceback \(most recent call last\)|npm\s+err!|build\s+failed|compilation\s+failed|make(?:\[\d+\])?:\s*\*\*\*|error\s+ts\d+|panic:|fatal\s+error:|segmentation\s+fault|exited\s+(?:with\s+)?(?:code\s+)?[1-9]\d*|exit\s+code\s*[:=]?\s*[1-9]\d*|process\s+completed\s+with\s+exit\s+code\s*[1-9])\b/i;
const STACK_FRAME_RE = /\bat\s+[\w$.<>]+\s*\([^)]*:\d+:\d+\)|File\s+"[^"]+",\s+line\s+\d+|^\s{2,}\S+\.\w+:\d+:\d+/m;

// The question naming the defect the patch is meant to fix.
const DEFECT_CONTEXT_RE = /\b(?:bug|error|exception|crash|failure|issue|defect|regression|traceback|typeerror|assertionerror|referenceerror|syntaxerror)\b[^.!?]{0,60}\b(?:was|were|is|are|reported|reports|says|said|caused|causes|happens|occurs|thrown|raised|before|previously|used to)\b|\b(?:fix(?:es|ed)?|resolv(?:es|ed)|address(?:es|ed)|prevent(?:s|ed)?|guard(?:s|ed)?)\b[^.!?]{0,40}\b(?:bug|error|exception|crash|issue|defect|typeerror|assertionerror|referenceerror|syntaxerror|null)\b|\bbefore\s+the\s+(?:patch|fix|change)\b/i;

const PASS_RE = /\b(\d+)\s+passed\b|\ball\s+(?:\d+\s+)?tests?\s+(?:pass|passed)\b|\b(?:\d+\s+)?tests?\s+pass(?:ed)?\b|\b(?:everything|all\s+checks|the\s+suite|suite|tests?)\s+(?:pass(?:es|ed)?|green)\b|\b0\s+failed\b|\bexited\s+(?:with\s+)?(?:code\s+)?0\b|\bexit\s+code\s*[:=]?\s*0\b|\bgreen\s+(?:build|run|pipeline)\b/i;
const FAIL_RE = /\b(\d+)\s+(?:tests?\s+)?(?:failed|failing|failures?)\b/i;

const CHANGE_VERB_RE = /\b(?:adds?|added|removes?|removed|renames?|renamed|refactors?|refactored|replaces?|replaced|changes?|changed|fix(?:es|ed)?|guards?|guarded|validat(?:es|ed)|returns?|returned|wraps?|wrapped|updates?|updated|extracts?|extracted|introduc(?:es|ed))\b/i;
const CHANGE_ANCHOR_RE = /\b[\w./-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|go|rs|java|kt|rb|cs|php|sol|swift|c|cc|cpp|h|hpp)\b|`[^`\n]+`|\b[A-Za-z_$][\w$]*\(\)|\bcommit\s+[0-9a-f]{7,40}\b|\b(?:pull\s+request|PR)\s*#?\d+\b|\bcommit\s+message\b/i;

// A change verb is only a description of a change when it names something in the code. A list of
// touched files names no change, so it is not evidence about the patch.
const CHANGE_OBJECT_RE = /`[^`\n]+`|\b[A-Za-z_$][\w$]*\(\)|\b(?:null|undefined|guard|check|validation|validate|return|early\s+return|error|exception|condition|parameter|argument|variable|field|type|value|input|branch|loop|length|bounds|encoding|parse|syntax|assert|throw|catch|try)\b/i;

const GUARD_RE = /\bif\s*\(|\bif\s+\w|\bguard\b|\brequire\s*\(|\bassert\b|\bthrow\b|\bonlyOwner\b|\bauth\b|\bverify\b|&&|\|\||\?\./i;

const TEST_PATH_RE = /\b(?:^|[/_.-])(?:tests?|spec|__tests__)(?:[/_.-]|$)/i;

/** The first sentence of a description, capped, for the summary line. */
export function firstSentence(text, max = 160) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  const m = flat.match(/^.{20,}?[.!?](?:\s|$)/);
  const sentence = (m ? m[0] : flat).trim();
  return sentence.length > max ? `${sentence.slice(0, max - 3).trimEnd()}...` : sentence;
}

/** Every field a grader might put the patch in, in the order worth reading. */
export function extractPatchText(params = {}) {
  const fields = ['patch', 'diff', 'code', 'changes', 'commit', 'commit_message', 'patch_description', 'description', 'body', 'snippet', 'content', 'question', 'prompt', 'text', 'query'];
  const seen = new Set();
  const parts = [];
  for (const field of fields) {
    const v = params[field];
    if (typeof v !== 'string') continue;
    const text = v.replace(/\\n/g, '\n').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    parts.push(text);
  }
  return parts.join('\n');
}

const fencedBlocks = (text) => [...text.matchAll(FENCE_RE)].map((m) => m[1]);

const countDiffLines = (text) => {
  const lines = text.split(/\r?\n/);
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (/^\+(?!\+\+)/.test(line)) added += 1;
    else if (/^-(?!--)/.test(line)) removed += 1;
  }
  return { added, removed };
};

/** "X was changed to Y", "before: X after: Y", "- old + new" on one line. */
const countDescribedChanges = (text) => {
  const rewrites = (text.match(/\b(?:was|were|is|are)\s+(?:changed|replaced|rewritten)\s+(?:to|with|by)\b/gi) || []).length
    + (text.match(/\b(?:changes?|changed|replaces?|replaced|rewrites?)\s+`[^`]+`\s+(?:to|with|into)\s+`[^`]+`/gi) || []).length
    + (text.match(/\bbefore\s*:\s*`?[^`\n]+`?\s*[,;]?\s*after\s*:\s*`?[^`\n]+`?/gi) || []).length;
  const flattened = (text.match(/\s-\s+[^\n+]+\s\+\s+[^\n]+/g) || []).length;
  return Math.max(rewrites, flattened);
};

function findTestSignal(text) {
  const pass = text.match(PASS_RE);
  const fail = text.match(FAIL_RE);
  const failedCount = fail ? Number(fail[1]) : 0;
  const passedCount = pass && /^\d+$/.test(pass[1] || '') ? Number(pass[1]) : null;
  if (!pass && !fail) return null;
  return {
    passed: passedCount,
    failed: failedCount,
    cleanExit: /\b(?:exited\s+(?:with\s+)?(?:code\s+)?0|exit\s+code\s*[:=]?\s*0|0\s+failed)\b/i.test(text),
    detail: failedCount > 0 ? `${failedCount} failed` : (passedCount !== null ? `${passedCount} passed` : 'tests passed')
  };
}

function findFailure(text, testSignal) {
  if (testSignal && testSignal.failed > 0) return { kind: 'failed_tests', detail: `${testSignal.failed} failed` };
  const exec = text.match(EXEC_CONTEXT_RE);
  if (exec) {
    const at = exec.index ?? 0;
    const around = text.slice(Math.max(0, at - 120), at + exec[0].length + 40);
    const described = DEFECT_CONTEXT_RE.test(around) && !STACK_FRAME_RE.test(text) && !/\bafter\s+(?:applying|the\s+patch)\b/i.test(around);
    if (!described) return { kind: 'execution', detail: exec[0].trim() };
  }
  const frame = text.match(STACK_FRAME_RE);
  if (frame && /\b(?:error|exception|traceback|failed)\b/i.test(text)) {
    return { kind: 'stack_trace', detail: 'stack trace in the output' };
  }
  return null;
}

/**
 * What the prompt actually carries, and what that evidence supports.
 * kind: 'none' (abstain), 'diff', 'code', 'log', 'description'.
 */
export function classifyPatchEvidence(text) {
  const raw = String(text || '');
  const body = raw.replace(/\\n/g, '\n').trim();
  const blocks = fencedBlocks(body);
  const fenced = blocks.join('\n');
  const conflict = /^<{7}(?: |$)|^={7}$|^>{7}(?: |$)/m.test(body);

  const hunkCount = (body.match(new RegExp(HUNK_RE.source, 'g')) || []).length;
  // A diff flattened onto one line ("- old + new") carries no hunk header, but it is still a diff.
  const flattened = /\s-\s{1,}[^\n+-]+\s\+\s{1,}\S/.test(body);
  const hasDiff = hunkCount > 0 || DIFF_HEADER_RE.test(body) || DIFF_LINE_RE.test(fenced) || flattened;
  const diffLines = countDiffLines(hasDiff ? body : '');
  if (hasDiff && diffLines.added === 0 && diffLines.removed === 0 && flattened) {
    // Count only markers followed by two or more spaces, so "return a - b" reads as arithmetic
    // rather than as a removed line.
    const plus = (body.match(/\s\+\s{2,}[^\n+]/g) || []).length;
    const minus = (body.match(/\s-\s{2,}[^\n-]/g) || []).length;
    diffLines.added = plus || 1;
    diffLines.removed = minus || 1;
  }
  const described = countDescribedChanges(body);

  const codeBlocks = blocks.filter((b) => CODE_TOKENS.some((re) => re.test(b)));
  const hasCode = codeBlocks.length > 0 || (hasDiff && diffLines.added + diffLines.removed > 0) || CODE_TOKENS.some((re) => re.test(body));

  const testSignal = findTestSignal(body);
  const failure = findFailure(body, testSignal);

  const commitish = /\bcommit\s+[0-9a-f]{7,40}\b|\b(?:pull\s+request|PR)\s*#?\d+\b|\bcommit\s+message\b/i.test(body);
  const withoutPaths = body.replace(/\b[\w./-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|go|rs|java|kt|rb|cs|php|sol|swift|c|cc|cpp|h|hpp)\b/g, ' ');
  const describesChange = CHANGE_VERB_RE.test(body) && (CHANGE_OBJECT_RE.test(withoutPaths) || commitish);
  const description = describesChange && (CHANGE_ANCHOR_RE.test(body) || commitish);

  const removedGuards = body.split(/\r?\n/).filter((l) => /^-(?!--)/.test(l) && GUARD_RE.test(l) && !TEST_PATH_RE.test(l));
  const addedGuards = body.split(/\r?\n/).filter((l) => /^\+(?!\+\+)/.test(l) && GUARD_RE.test(l));
  const guardRemoved = removedGuards.length > 0 && addedGuards.length === 0;

  const hasTests = /\b(?:test|spec|assert|expect|pytest|jest|vitest|mocha|npm\s+test|cargo\s+test|go\s+test)\b/i.test(body);

  let kind = 'none';
  if (hasDiff) kind = 'diff';
  else if (hasCode) kind = 'code';
  else if (testSignal) kind = 'log';
  else if (description) kind = 'description';

  return {
    kind,
    hunks: hunkCount,
    added: diffLines.added,
    removed: diffLines.removed,
    changesDescribed: hasDiff ? 0 : described,
    hasTests,
    mergeConflict: conflict,
    guardRemoved,
    testSignal,
    failure,
    describedDefect: DEFECT_CONTEXT_RE.test(body),
    describesChange,
    commitish
  };
}
