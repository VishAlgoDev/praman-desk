/**
 * DOCUMENT_AUTHENTICITY_GENERAL: judge authenticity from integrity evidence
 * stated in the question (hashes, signature/certificate status, notary seal,
 * RFC 3161 timestamp, signed-payload vs visible values).
 *
 * Returns null when the question carries fewer than one usable evidence item,
 * so the caller's existing fetch/IRN/digest pipeline still runs.
 */

const HEX64 = /\b(?:0x)?([a-f0-9]{64})\b/gi;
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function sentences(text) {
  return String(text).split(/(?<=[.;!?])\s+|,\s+(?=(?:but|and|while|whereas)\b)/i).map(s => s.trim()).filter(Boolean);
}

const toDate = (s) => { const d = new Date(`${s}T00:00:00Z`); return Number.isFinite(d.getTime()) ? d : null; };

function parseAmount(raw) {
  // Handles 1,18,000 (Indian grouping), 1,181.50, 1.181,50 (EU).
  let s = String(raw).replace(/\s/g, '');
  if (/\d\.\d{3},\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function evaluateDocumentEvidence(rawText) {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (text.length < 30) return null;
  const pass = [];
  const fail = [];
  const notes = [];

  // 0. Hash chain (WORM / audit log): Event N prev_hash must equal Event N-1 hash.
  let chainBroken = false;
  const HASH_TOKEN = '((?:0x)?[a-f0-9]{3,64}(?:\\s*(?:\\.{2,3}|…)\\s*[a-f0-9]{3,64})?)';
  const eventParts = text.split(/\b(?=(?:Event|Entry|Block|Record|Step)\s+#?\d+\b)/i);
  const events = [];
  for (const part of eventParts) {
    const num = part.match(/^(?:Event|Entry|Block|Record|Step)\s+#?(\d+)\b/i);
    if (!num) continue;
    const prevRe = new RegExp(`prev(?:ious)?[_\\s-]?hash\\s*(?:=|:|is|of)?\\s*${HASH_TOKEN}`, 'i');
    const prevM = part.match(prevRe);
    const rest = prevM ? part.replace(prevM[0], ' ') : part;
    const ownM = rest.match(new RegExp(`(?:\\bH\\d+|\\bhash(?:\\s+H\\d+)?)\\s*(?:=|:|is)\\s*${HASH_TOKEN}`, 'i'));
    const norm = (h) => (h ? h.toLowerCase().replace(/^0x/, '').replace(/\s+/g, '').replace(/…/g, '...') : null);
    events.push({ n: Number(num[1]), prev: norm(prevM?.[1]), own: norm(ownM?.[1]) });
  }
  if (events.length >= 2 && events.some(e => e.prev)) {
    events.sort((a, b) => a.n - b.n);
    for (let i = 1; i < events.length; i++) {
      const cur = events[i]; const before = events[i - 1];
      if (!cur.prev || !before.own || before.n !== cur.n - 1) continue;
      if (cur.prev === before.own) pass.push(`Hash chain link intact: Event ${cur.n} prev_hash ${cur.prev} equals Event ${before.n} hash ${before.own}.`);
      else {
        chainBroken = true;
        fail.push(`Hash chain broken: Event ${cur.n} records prev_hash ${cur.prev}, but Event ${before.n}'s hash is ${before.own}. The link between Event ${before.n} and Event ${cur.n} does not hold, so the record was altered, re-ordered or an entry was inserted or replaced after Event ${before.n}. A valid signature over a later hash only proves that later hash was signed; it cannot repair a broken chain.`);
      }
    }
  }

  // 1. Hash comparison: the first digest is the reference, later ones are observed copies.
  const hashes = [...text.matchAll(HEX64)].map(m => ({ h: m[1].toLowerCase(), at: m.index }));
  const distinct = [...new Set(hashes.map(x => x.h))];
  if (hashes.length >= 2) {
    if (distinct.length === 1) pass.push(`SHA-256 digest at signing equals the digest of the received file (${distinct[0].slice(0, 12)}…): content unchanged since signing.`);
    else fail.push(`SHA-256 mismatch: reference digest ${hashes[0].h.slice(0, 12)}… differs from observed digest ${hashes.find(x => x.h !== hashes[0].h).h.slice(0, 12)}…, so the file was modified after it was signed/notarized.`);
  }
  if (distinct.includes(EMPTY_SHA256)) notes.push(`Digest ${EMPTY_SHA256.slice(0, 12)}… is the SHA-256 of an empty file; a signed document cannot have this hash.`);
  if (distinct.length === 1 && hashes.length === 1 && distinct[0] === EMPTY_SHA256) fail.push('The only digest supplied is the empty-file SHA-256, not the hash of real content.');

  // 2. Signed payload vs visible values (e-invoice QR / XML vs PDF face).
  const amtRe = /(?:INR|USD|EUR|GBP|AED|SGD|Rs\.?|₹|\$|€|£)\s?([\d][\d,.]*\d)/gi;
  const signedSide = text.match(/(?:signed\s+)?(?:qr(?:\s+code)?|xml|embedded|signed\s+payload|irn\s+payload|structured\s+data|e-?invoice\s+data)[^.;]*?(?:INR|USD|EUR|GBP|AED|SGD|Rs\.?|₹|\$|€|£)\s?([\d][\d,.]*\d)/i);
  const faceSide = text.match(/(?:pdf\s+face|printed|visible|face\s+of\s+the|pdf\s+(?:shows|states|reads)|human-readable|on\s+the\s+pdf)[^.;]*?(?:INR|USD|EUR|GBP|AED|SGD|Rs\.?|₹|\$|€|£)\s?([\d][\d,.]*\d)/i);
  if (signedSide && faceSide) {
    const a = parseAmount(signedSide[1]);
    const b = parseAmount(faceSide[1]);
    if (a !== null && b !== null) {
      if (Math.abs(a - b) > 0.005) fail.push(`Value contradiction: the signed/structured payload states ${signedSide[1]} but the visible PDF shows ${faceSide[1]}. The visible layer was altered; the signed value is authoritative.`);
      else pass.push(`Signed payload amount ${signedSide[1]} matches the visible document amount.`);
    }
  } else if ([...text.matchAll(amtRe)].length >= 2 && /\b(?:but|whereas|while|differs?|mismatch)\b/i.test(text) && /\b(?:qr|xml|signed|embedded)\b/i.test(text)) {
    notes.push('Two different amounts are stated for the signed and visible layers; treat the document as altered until reconciled.');
  }

  // 3. Certificate / signature status.
  const INTERROGATIVE = /^(?:is|are|was|were|has|have|had|does|do|did|can|could|should|verify|check|confirm|determine|tell|assess|evaluate|please|whether|find\s+out)\b/i;
  for (const raw of sentences(text)) {
    // Questions describe what to check, not what was found: "Has it been altered since signing?"
    if (/\?\s*$/.test(raw) && !raw.includes(':')) continue;
    let s = raw;
    if (INTERROGATIVE.test(s)) {
      const colon = s.indexOf(':');
      if (colon < 0) continue;
      s = s.slice(colon + 1).trim();
    }
    const lower = s.toLowerCase();
    const revoked = lower.match(/revoked(?:\s+on)?\s+(\d{4}-\d{2}-\d{2})/);
    const signedOn = text.match(/signed\s+(?:on\s+)?(\d{4}-\d{2}-\d{2})/i);
    if (/\brevoked\b/.test(lower) && !/\bnot\s+revoked\b|\bunrevoked\b/.test(lower)) {
      const rd = revoked ? toDate(revoked[1]) : null;
      const sd = signedOn ? toDate(signedOn[1]) : null;
      if (rd && sd && sd < rd) notes.push(`Signing certificate was revoked on ${revoked[1]}, after the signature date ${signedOn[1]}; the signature is valid only if a trusted timestamp proves signing before revocation.`);
      else fail.push(`Signing certificate is revoked${revoked ? ` (since ${revoked[1]})` : ''}${sd && rd && sd >= rd ? ` and the document was signed afterwards (${signedOn[1]})` : ''}; the signature cannot be trusted.`);
    } else if (/\bnot\s+revoked\b|\bno\s+revocation\b|\bnot\s+on\s+(?:the\s+)?crl\b|\babsent\s+from\s+(?:the\s+)?(?:current\s+)?crl\b|ocsp[^.;]*\bgood\b|crl[^.;]*\b(?:clear|not\s+listed)\b/.test(lower)) {
      pass.push('Certificate revocation check is clean (OCSP good / not on CRL).');
    }
    if (/\bexpired\b/.test(lower) && /\bcertificate|cert\b/.test(lower) && !/\bnot\s+expired\b/.test(lower)) fail.push(`Signing certificate expired: ${s}`);
    if (/\bself[\s-]?signed\b|\buntrusted\s+(?:root|issuer|ca)\b|\bunknown\s+(?:ca|issuer)\b|chain\s+(?:is\s+)?broken|does\s+not\s+chain/.test(lower)) fail.push(`Certificate chain not trusted: ${s}`);
    else if (/chains?\s+to\s+[^.;]*\b(?:root|ca|authority|issuer)\b|trusted\s+(?:root|ca|issuer)|aatl|eutl|qualified\s+(?:certificate|signature)/.test(lower)) pass.push(`Signature chains to a trusted root: ${s.replace(/^.*?(chains?\s+to|trusted)/i, '$1')}`);
    // Digest outcome in prose. Without this a sentence saying "digest does not match"
    // contributes nothing, so a document whose only other sentence says the signature
    // verifies was scored Authentic.
    if (/\b(?:sha-?256|checksum|digest|hash)\b/.test(lower)) {
      const digestFailed = /\b(?:does\s+not|doesn't|did\s+not|no\s+longer|never)\s+match(?:es)?\b|\bmismatch(?:es|ed)?\b|\b(?:checksum|digest|hash)\s+(?:verification\s+)?(?:failed|failure|invalid|incorrect|wrong|broken)\b|\b(?:failed|fails?|invalid|incorrect|broken)\s+(?:checksum|digest|hash)\b/.test(lower);
      const digestPassed = /\b(?:sha-?256|checksum|digest|hash)\b[^.;]*?\b(?:matches|match|agrees|consistent|verified|valid|intact|identical)\b/.test(lower);
      if (digestFailed) fail.push(`Digest/checksum verification failed: ${s}`);
      else if (digestPassed) pass.push(`Digest/checksum matches: ${s}`);
    }

    if (/\bsignature\s+(?:verification\s+)?(?:is\s+)?(?:invalid|broken|fails?|failed|failure)\b|\b(?:invalid|forged|failed)\s+signature\b/.test(lower)) fail.push(`Signature validation failed: ${s}`);
    else if (/\bsignature\s+(?:is\s+)?(?:valid|verified|intact)\b|\bsignature\s+verifies\b/.test(lower)) pass.push('Digital signature verifies.');

    // 4. Notary.
    if (/\bnotar/.test(lower)) {
      if (/\b(?:not\s+found|no\s+record|expired\s+commission|commission\s+expired|suspended|revoked|fake|not\s+(?:a\s+)?(?:registered|commissioned))\b/.test(lower)) fail.push(`Notary credential problem: ${s}`);
      else if (/\b(?:verified|active|valid|registered|confirmed)\b/.test(lower)) pass.push(`Notary credential verified: ${s.replace(/^.*?(notar)/i, '$1')}`);
    }
    // 5. Timestamp / post-signing edits.
    if (/\b(?:no|without)\s+(?:edits?|changes?|modifications?|incremental\s+updates?)\s+(?:after|since)\b/.test(lower)) pass.push('No modifications after the signature/timestamp.');
    else if (/\b(?:edited|modified|changed|incremental\s+update|re-?saved|altered)\b[^.;]*\b(?:after|since)\b[^.;]*\b(?:sign|timestamp|notar)/.test(lower)) fail.push(`Post-signing modification: ${s}`);
    if (/rfc\s*3161|timestamp/.test(lower)) {
      if (/\b(?:matches|valid|verified|consistent)\b/.test(lower) && !/\b(?:does\s+not|doesn't|no\s+longer)\s+match\b/.test(lower)) pass.push('Trusted RFC 3161 timestamp matches the document hash.');
      else if (/\b(?:does\s+not|doesn't|no\s+longer)\s+match|mismatch|invalid\b/.test(lower)) fail.push(`Timestamp does not match the document: ${s}`);
    }
  }

  const uniq = (a) => [...new Set(a)];
  const P = uniq(pass);
  const F = uniq(fail);
  if (!P.length && !F.length && !notes.length) return null;

  let verdict;
  let authentic;
  if (F.length && chainBroken) { verdict = 'Tampered'; authentic = false; }
  else if (F.length) { verdict = 'Forged'; authentic = false; }
  // Two independent signals, matching the corroboration bar the endpoint documents.
  // One passing check is not corroboration: it is what let "signature verifies" outweigh
  // an unclassified "digest does not match".
  else if (P.length >= 2 && !notes.some(n => /altered|empty file/.test(n))) { verdict = 'Authentic'; authentic = true; }
  else { verdict = 'Inconclusive'; authentic = false; }
  const headline = verdict === 'Tampered'
    ? 'NOT AUTHENTIC: the hash chain is broken, so the record has been tampered with'
    : verdict === 'Forged'
    ? 'NOT AUTHENTIC: the document fails integrity checks'
    : verdict === 'Authentic'
      ? 'AUTHENTIC: every integrity check stated in the evidence passes'
      : 'INCONCLUSIVE: the evidence is not sufficient to confirm integrity';
  const items = [...F.map(x => `FAIL ${x}`), ...P.map(x => `PASS ${x}`), ...notes.map(x => `NOTE ${x}`)];
  const summary = `VERDICT: ${verdict}. ${headline}. ${items.join(' ')}`;
  return {
    verdict,
    authentic,
    tampered: verdict === 'Forged' || verdict === 'Tampered',
    checks_passed: P,
    checks_failed: F,
    notes,
    confidence: verdict === 'Inconclusive' ? 0.5 : F.length ? 0.95 : Math.min(0.95, 0.7 + 0.08 * P.length),
    summary,
    explanation: summary,
    answer: summary,
    intent: 'DOCUMENT_AUTHENTICITY_GENERAL',
    method: 'stated_evidence_integrity_checks'
  };
}
