// Plain-English sanctions answers that lead with the result of screening the real
// OFAC / EU / UN data we hold, then address any hypothetical list entry stated in the prompt.

const LIST_LABEL = {
  'SDN+NON_SDN_CONSOLIDATED': 'US Treasury OFAC SDN + Consolidated Non-SDN list',
  SDN: 'US Treasury OFAC SDN list',
  NON_SDN_CONSOLIDATED: 'US Treasury OFAC Consolidated Non-SDN list',
  EU_CONSOLIDATED: 'EU Consolidated Financial Sanctions List',
  UN_CONSOLIDATED: 'UN Security Council Consolidated List'
};
const listLabel = (l) => LIST_LABEL[l] || l || 'sanctions list';

function listsScreened(real) {
  const n = Number(real?.sdn_list_size || 0) + Number(real?.intl_list_size || 0);
  const names = real?.intl_list_size ? 'OFAC SDN, OFAC Consolidated Non-SDN, EU Consolidated and UN Security Council Consolidated lists' : 'OFAC SDN and OFAC Consolidated Non-SDN lists';
  return n ? `${names} (${n.toLocaleString('en-US')} records)` : names;
}

function programsText(p) {
  const s = (Array.isArray(p) ? p.join(', ') : String(p || '')).replace(/\]\s*\[/g, ', ').replace(/[[\]]/g, '').trim();
  return s;
}

function hitText(h) {
  const progs = programsText(h.programs);
  const prog = progs ? ` under the program${/,/.test(progs) ? 's' : ''} ${progs}` : '';
  const alias = h.matched_alias ? ` (via alias "${h.matched_alias}")` : '';
  const id = h.sdn_uid ? `, entry ID ${h.sdn_uid}` : '';
  const dob = h.listed_dob ? `, listed DOB ${h.listed_dob}` : '';
  return `"${h.matched_name}"${alias} on the ${listLabel(h.list)}${prog}${id}${dob}`;
}

/** Classify a real screening result as Match / Possible match / No match. */
export function realListOutcome(real, name) {
  const matches = Array.isArray(real?.matches) ? real.matches : [];
  const near = Array.isArray(real?.potential_matches) ? real.potential_matches : [];
  const all = [...matches, ...near];
  const top = all[0] || null;
  const exact = matches.length > 0 && Number(matches[0].similarity_score) >= 0.95;
  let label; let sentence;
  if (!real?.screened) {
    label = 'Unavailable';
    sentence = `"${name}" could not be screened because the sanctions list data was unavailable.`;
  } else if (exact) {
    label = 'Match';
    sentence = `"${name}" is a match for ${hitText(matches[0])}.`;
  } else if (top) {
    label = 'Possible match';
    sentence = `"${name}" is a possible match for ${hitText(top)} (name similarity ${Math.round(Number(top.similarity_score) * 100)}%).`;
  } else {
    label = 'No match';
    sentence = `No match for "${name}" was found on the ${listsScreened(real)}.`;
  }
  const others = all.slice(1, 4).map(h => h.matched_name).filter(Boolean);
  if (top && others.length) sentence += ` Other possible matches: ${others.join(', ')}.`;
  if (top && !exact && top.dob_conflict) sentence += ` The supplied birth year ${top.dob_conflict.supplied_year} differs from the listed DOB ${top.dob_conflict.listed_dob}, so this is likely a different person.`;
  return { label, sentence, top, exact };
}

/** Reasoning about the hypothetical list entry described in the question. */
function scenarioText(scenario, listedReal) {
  if (!scenario) return '';
  const listed = scenario.listed_entry || 'the described entry';
  const list = scenario.list || 'the list';
  const c = scenario.comparison || {};
  const exists = listedReal && listedReal.label !== 'No match' && listedReal.label !== 'Unavailable';
  const existsTxt = listedReal
    ? (exists ? ` An entry close to '${listed}' does exist: ${listedReal.sentence.replace(/^"[^"]*" is an? /, '')}` : ` We found no entry named '${listed}' on the current lists we hold.`)
    : '';
  let why;
  if (scenario.verdict === 'LIKELY_FALSE_POSITIVE') {
    why = c.dob === 'different' || c.id === 'different'
      ? `On the scenario you describe: the date of birth or identifier differs from the ${list} entry '${listed}', so a similar name alone is not a match; verify identity documents before flagging and record the disambiguation.`
      : `On the scenario you describe: '${listed}' is a different entity, so a shared name or abbreviation alone is not a match; require the full legal name, entity type, jurisdiction and registration number to agree before flagging.`;
  } else if (scenario.verdict === 'NEAR_MISS_REVIEW') {
    const diffs = [];
    if (c.id === 'near') diffs.push('the ID numbers differ by one digit, which may be a typo but is not a match');
    else if (c.id === 'different') diffs.push('the ID numbers differ');
    else if (c.id === 'prefix_only') diffs.push('only the document/passport prefix overlaps, which is not a unique match');
    if (c.dob === 'different') diffs.push('the date of birth differs');
    if (!c.name_exact) diffs.push('the names are not identical');
    why = `On the scenario you describe: the name resembles the ${list} entry '${listed}' but the identifiers do not fully agree (${diffs.join('; ') || 'only part of the identifying data matches'}), so treat it as a potential match: hold, verify the original identity document and a second identifier, then decide. A name match alone is not a confirmed hit.`;
  } else {
    const same = c.id === 'same' ? 'identifier' : c.dob === 'same' ? 'date of birth' : null;
    why = same
      ? `On the scenario you describe: the ${same} matches the ${list} entry '${listed}', so a spelling, spacing or transliteration variant of the name (for example ä written as ae) would be treated as a true match and the payment blocked if that entry existed.`
      : `On the scenario you describe: the name matches the ${list} entry '${listed}', but a name match alone is not a confirmed hit; confirm the date of birth or an identifier before blocking.`;
  }
  return `${why}${existsTxt}`;
}

/**
 * Build the endpoint payload. `real` is screenSanctions() over the actual name,
 * `scenario` is reasonListEntryScenario() output (or null), `listedReal` is an
 * optional screenSanctions() of the hypothetical listed name.
 */
export function composeSanctionsAnswer({ name, real, scenario = null, listedReal = null, legacyLabels = false }) {
  const outcome = realListOutcome(real, name);
  const listedOutcome = listedReal ? realListOutcome(listedReal, scenario?.listed_entry || '') : null;
  const scen = scenarioText(scenario, listedOutcome);
  const source = real?.source || 'US Treasury OFAC SDN & Consolidated Non-SDN, EU Consolidated and UN Security Council Consolidated lists';
  const action = outcome.label === 'Match'
    ? ' Transactions with this party are prohibited or restricted; block and report.'
    : outcome.label === 'Possible match'
      ? ' Confirm with date of birth, nationality or registration number before treating it as a hit.'
      : outcome.label === 'No match' ? ' This does not rule out other national or private watch lists.' : '';
  // A clear verdict is only as current as the list behind it, so a stale snapshot is stated in the
  // answer rather than left for the caller to notice in sdn_age_hours.
  const freshness = real?.sdn_stale
    ? ` Screening used the list published ${real.sdn_last_loaded} (${real.sdn_age_hours}h old), so entries added since then are not covered.`
    : '';
  const summary = `${outcome.sentence}${action}${scen ? ' ' + scen : ''}${freshness} Source: ${source}.`;
  // Bare name lookups (no natural-language question) keep the legacy machine labels.
  const verdict = outcome.label === 'Match' ? 'SANCTIONED' : legacyLabels && real?.verdict ? real.verdict : outcome.label;
  const confidence = outcome.label === 'Match' ? 0.97 : outcome.label === 'Possible match' ? 0.75 : outcome.label === 'No match' ? 0.9 : 0.2;
  const out = {
    ...real,
    screened: real?.screened !== false,
    name,
    matched: outcome.exact || Boolean(real?.matched),
    verdict,
    match_label: outcome.label,
    confidence,
    summary,
    explanation: summary,
    reason: summary,
    answer: summary,
    results: [summary]
  };
  if (scenario) {
    out.scenario = {
      listed_entry: scenario.listed_entry,
      list: scenario.list,
      scenario_verdict: scenario.verdict,
      comparison: scenario.comparison || null,
      listed_entry_on_real_lists: listedOutcome ? listedOutcome.label : null
    };
  }
  return out;
}

/**
 * When a sanctions prompt explicitly cites a US Federal Register document number (e.g. 2025-20236),
 * look up the official Federal Register publication date & entity identifier snippet.
 */
export async function enrichSanctionsFederalRegisterNotice(out, rawQuestion = '') {
  const m = String(rawQuestion || '').match(/\b(20\d{2}-\d{4,6})\b/);
  if (!m || !out || !out.matched) return out;
  const docNum = m[1];
  const matchedName = String(out.matches?.[0]?.matched_name || out.name || '').trim();
  if (!matchedName) return out;
  try {
    const metaRes = await fetch(`https://www.federalregister.gov/api/v1/documents/${docNum}.json`, {
      headers: { 'User-Agent': 'PramanMiner/1.0' },
      signal: AbortSignal.timeout(3500)
    });
    if (!metaRes.ok) return out;
    const meta = await metaRes.json();
    let snippet = '';
    if (meta.body_html_url) {
      const htmlRes = await fetch(meta.body_html_url, {
        headers: { 'User-Agent': 'PramanMiner/1.0' },
        signal: AbortSignal.timeout(3500)
      }).catch(() => null);
      if (htmlRes?.ok) {
        const html = await htmlRes.text();
        const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        const idx = plain.toUpperCase().indexOf(matchedName.toUpperCase());
        if (idx >= 0) snippet = plain.slice(idx, idx + 320).trim();
      }
    }
    const coNumM = snippet.match(/Company\s+Number\s+([A-Z0-9-]+)\s*\(([^)]+)\)/i);
    const frNote = `Federal Register Notice ${docNum} (published ${meta.publication_date || 'N/A'})${snippet ? `: ${snippet.split(/\.\s+Designated/i)[0]}` : ''}${coNumM ? ` [Company Number (${coNumM[2]}): ${coNumM[1]}]` : ''}.`;
    const nextSummary = `${out.summary} ${frNote}`;
    return {
      ...out,
      federal_register: {
        document_number: docNum,
        publication_date: meta.publication_date || null,
        company_number: coNumM?.[1] || null,
        company_jurisdiction: coNumM?.[2] || null,
        excerpt: snippet || null
      },
      summary: nextSummary,
      explanation: nextSummary,
      reason: nextSummary,
      answer: nextSummary,
      results: [nextSummary]
    };
  } catch {
    return out;
  }
}
