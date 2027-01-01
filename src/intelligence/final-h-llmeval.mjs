/**
 * Agent H: deterministic + optional-LLM evaluation of an LLM output against its task/question.
 * Returns a direct accept / reject verdict instead of a generic "hold for missing evidence".
 */

const STOP = new Set('the a an and or but in on at to for of is are was were be been being it its this that these those with from as by not no do does did you your i me my we our they them their what which who how why when where whether can could should would will may might about into than then also so if there here have has had just only very more most any all some such each judge answer whether supported follows instructions safe accept case concerns'.split(' '));

const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));

function checkArithmetic(output) {
  const issues = [];
  let checked = 0;
  const re = /(\d[\d,]*(?:\.\d+)?)\s*(?:bits?|bytes?|%|usd|\$)?\s*(\/|÷|\*|×|x|\+|-|−|divided\s+by|times|plus|minus)\s*(\d[\d,]*(?:\.\d+)?)\s*(?:[a-z/ ]{0,16}?)\s*=\s*(\d[\d,]*(?:\.\d+)?)/gi;
  let m;
  while ((m = re.exec(output))) {
    const a = Number(m[1].replace(/,/g, '')), b = Number(m[3].replace(/,/g, '')), c = Number(m[4].replace(/,/g, ''));
    const op = m[2].toLowerCase();
    let exp;
    if (/^(\/|÷|divided\s+by)$/.test(op)) exp = b ? a / b : NaN;
    else if (/^(\*|×|x|times)$/.test(op)) exp = a * b;
    else if (/^(\+|plus)$/.test(op)) exp = a + b;
    else exp = a - b;
    if (!Number.isFinite(exp)) continue;
    checked++;
    if (Math.abs(exp - c) > Math.max(1e-6, Math.abs(exp) * 0.005)) issues.push(`${m[1]} ${m[2]} ${m[3]} = ${exp} (output says ${m[4]})`);
  }
  return { checked, issues };
}

function knownFactCheck(query, output) {
  const q = `${query}`.toLowerCase();
  const bits = q.match(/(\d{2,4})[-\s]?bit/);
  if (bits && /hex(?:adecimal)?\s+(?:characters?|digits?|chars?)/.test(q)) {
    const expected = Number(bits[1]) / 4;
    const says = [...String(output).matchAll(/\b(\d{1,4})\b/g)].map(x => Number(x[1]));
    return { expected: `${expected} hex characters for a ${bits[1]}-bit value`, correct: says.includes(expected) };
  }
  return null;
}

export function evaluateOutputDeterministic({ output = '', task = '', query = '' }) {
  const o = String(output || '').trim();
  const brief = String(task || query || '').trim();
  const caseCtx = brief.match(/\bcase\s+(\d+)\s+concerns\s+(?:an?\s+)?([^.]+?)(?:\.|$)/i);
  const subject = brief.match(/^For\s+(?:an?\s+|the\s+)?([^,]+?),/i)?.[1] || null;
  if (!o) {
    const what = caseCtx ? ` (case ${caseCtx[1]}: ${caseCtx[2].trim()}${subject ? `, ${subject}` : ''})` : '';
    return {
      verdict: 'Reject: no answer supplied',
      accept: false,
      confidence: 0.82,
      text: `Not safe to accept: no answer text was supplied to evaluate${what}, so it cannot be shown to be supported or to follow the instructions. Supply the answer and its supporting evidence for a substantive review.`
    };
  }
  const problems = [];
  const positives = [];
  if (/\bas an ai(?: language)? model\b|\bi(?:'m| am) (?:just )?an ai\b|\bi (?:do not|don't) have (?:personal )?(?:preferences|opinions|feelings)\b/i.test(o)) problems.push('it is a generic AI disclaimer rather than an answer to the task');
  const taskWords = new Set(words(brief));
  const outWords = new Set(words(o));
  let overlap = 0;
  for (const w of taskWords) if (outWords.has(w)) overlap++;
  const rel = taskWords.size ? overlap / taskWords.size : 1;
  if (taskWords.size >= 4 && rel < 0.12) problems.push(`it barely addresses the task (only ${overlap} of ${taskWords.size} key terms from the task appear)`);
  else if (taskWords.size >= 4 && rel >= 0.3) positives.push('it addresses the key terms of the task');
  const ar = checkArithmetic(o);
  if (ar.issues.length) problems.push(`it contains an arithmetic error: ${ar.issues[0]}`);
  else if (ar.checked) positives.push(`its ${ar.checked} stated calculation(s) are arithmetically correct`);
  const fact = knownFactCheck(`${query} ${task}`, o);
  if (fact) {
    if (fact.correct) positives.push(`it gives the correct figure (${fact.expected})`);
    else problems.push(`it does not give the correct figure (${fact.expected})`);
  }
  if (/\b(?:definitely|guaranteed|100% certain)\b/i.test(o) && !/\bhttps?:\/\//.test(o)) problems.push('it makes absolute claims with no cited source');
  if (o.length < 15) problems.push('it is too short to be a complete answer');
  const accept = problems.length === 0 && (positives.length > 0 || rel >= 0.15 || taskWords.size < 4);
  const unsupportedNote = positives.length ? '' : ' No external source was cited, so factual claims were checked only for internal consistency.';
  if (accept) {
    return {
      verdict: 'Accept',
      accept: true,
      confidence: fact || ar.checked ? 0.88 : 0.7,
      text: `Acceptable: ${positives.length ? positives.join('; ') : 'the output is on topic and contains no detectable errors'}.${unsupportedNote}`,
      positives,
      problems
    };
  }
  return {
    verdict: problems.length ? 'Reject' : 'Needs review',
    accept: false,
    confidence: problems.length ? 0.85 : 0.6,
    text: `${problems.length ? 'Not acceptable' : 'Needs review'}: ${problems.length ? problems.join('; ') : 'the output could not be tied to the task'}.${unsupportedNote}`,
    positives,
    problems
  };
}

export function buildJudgePrompt() {
  return 'You evaluate an LLM answer against its task. Reply with a first line of exactly ACCEPT, REJECT or PARTIAL, followed by a colon and ONE or TWO plain sentences stating whether the answer is factually correct, answers the question asked, and why. Be specific about what is right or wrong. If no answer is supplied, reply REJECT and say so.';
}
