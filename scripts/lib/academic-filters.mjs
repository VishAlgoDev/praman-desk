/**
 * Admission rules for ACADEMIC_SEARCH_GENERAL rows, kept out of the builder so a test can read
 * them without paging Crossref.
 *
 * Crossref files book reviews, corrections, replies and conference abstracts under the same
 * journal-article type as papers, and lists organisations as the author of some records. A row
 * built from one of those answers "who is the first author" with a body name, or presents a
 * correction as a paper. The devnode material checker rejected exactly those rows as off_intent.
 *
 * A title of fewer than four words does not name a topic, and the checker flagged those rows as
 * needs_review. A title in a script the judge cannot read (Arabic, Cyrillic, CJK, Hangul, Hebrew,
 * Thai, Greek) cannot be verified from text either, so it is refused for the same reason.
 */

const NOT_A_PAPER = /\b(erratum|corrigendum|correction to|retraction|retracted|editorial|preface|foreword|book review|book reviews|authors? reply|reply to|comment on|in memoriam|obituary|table of contents|front matter|back matter|in this issue|special issue|index)\b|\babstracts?\s+(?:[a-z]{0,3}\d|\d)|\b\d{1,2}[a-z]\.\d{1,3}\b/i;

const ORG = /\b(institute|university|academy|society|laboratory|centre|center|college|department|school|foundation|association|consortium|committee|council|ministry|agency|hospital|group|commission|bureau|office|panel|board|trust|inc|ltd|gmbh|corp)\b/i;

export const MIN_TITLE_WORDS = 4;

export function isResearchItem(title) {
  const text = String(title ?? '').trim();
  if (!text) return false;
  if (NOT_A_PAPER.test(text)) return false;
  return text.split(/\s+/).length >= MIN_TITLE_WORDS;
}

// A personal author has a family name in the Crossref record. A record that carries only an
// organisation, or one free-text name that is an organisation, cannot answer "first author".
export function isPersonalAuthor(author = {}) {
  const family = String(author.family ?? '').trim();
  const given = String(author.given ?? '').trim();
  if (family) return !ORG.test(family) || Boolean(given);
  const name = String(author.name ?? '').trim();
  return Boolean(name) && !ORG.test(name) && name.split(/\s+/).length >= 2;
}

export function isLatinScript(text) {
  for (const ch of String(text ?? '')) {
    const o = ch.codePointAt(0);
    if ((o >= 0x0370 && o <= 0x03ff) || (o >= 0x0400 && o <= 0x04ff) || (o >= 0x0590 && o <= 0x05ff)
      || (o >= 0x0600 && o <= 0x06ff) || (o >= 0x0e00 && o <= 0x0e7f) || (o >= 0x4e00 && o <= 0x9fff)
      || (o >= 0xac00 && o <= 0xd7af)) return false;
  }
  return true;
}
