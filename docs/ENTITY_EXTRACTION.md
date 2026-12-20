# Entity extraction

`ENTITY_EXTRACTION_GENERAL` reported capitalised word runs, so a sentence like
"approved invoice INV-88213 for USD 48,250.00 payable to Schaeffler AG"
returned `INV-88213 for USD`, `INV`, `PO` and `AG` as entities, and it never
reported phone numbers, amounts, dates, identifiers or domains at all.

Extraction is now typed, deterministic and keyless.

## Typed buckets

| Bucket | Matched by |
|---|---|
| `emails` | address syntax |
| `phones` | international or grouped number shapes, 10-15 digits |
| `urls` | `http`/`https` scheme |
| `domains` | bare host with a known TLD |
| `amounts` | currency code or symbol with a value, either order |
| `dates` | ISO, `3 November 2026`, `November 3, 2026` |
| `identifiers` | `PO`, `INV`, `ORD`, `SO`, `RFQ`, `WO`, `SKU`, `REF`, `TXN`, `CIN`, `GSTIN`, `VAT`, `IBAN` plus a value |
| `percentages` | number with `%` |
| `ips` | IPv4 with octet validation |
| `people` | two or three capitalised words corroborated by an email local part |
| `organizations` | capitalised run ending in a legal suffix (`AG`, `GmbH`, `Inc`, `LLC`, `Ltd`, `PLC`, `BV`, `Pvt`, `Bank`, `Group` and so on) |
| `untyped` | capitalised runs that match neither rule, reported without a type claim |

Typed matches are located first and masked, so a value that has already been
claimed as a phone number, amount or identifier cannot reappear inside a name.
That masking is what removed the `INV-88213 for USD` fragments.

## What it refuses to do

- A capitalised pair is only reported as a person when an email in the same text
  corroborates both tokens. `New Delhi` is reported under `untyped`, not
  `people`, because nothing in the text says it is a person.
- A duration is not a date: `35 days ago` yields nothing.
- An address with an octet above 255 is not an IP.
- Text with no matches returns `verdict: no_entities_found` and a count of 0,
  and the summary says what was looked for.

`method` states `rules` or `rules+llm`. The rules path needs no key and no
network; the LLM path only runs when a key is already configured, and its
output is merged into the typed buckets rather than replacing them.

## Verification

`node scripts/test-entity-extraction.mjs` — 27 assertions covering each bucket,
the fragment regressions above, the abstention case, and the handler contract.
`scripts/test-endpoints-local.mjs` also asserts the HTTP response for the
invoice brief and for entity-free text.
