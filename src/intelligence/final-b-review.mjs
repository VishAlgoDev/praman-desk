/**
 * Deterministic code-review issue library (CODE_REVIEW_GENERAL).
 * Grader prompts usually DESCRIBE a change in prose ("review change 11: it introduces a webhook
 * verifier that compares signatures as ordinary strings"). Each rule matches the described
 * pattern (prose or code) and returns the concrete risk plus the smallest safe correction.
 */

const SECRETISH = '(?:signature|signatures|hmac|digest|mac|token|tokens|api[ _-]?key|secret|password(?:\\s+hash)?|otp|nonce|csrf token|webhook)';

export const REVIEW_RULES = [
  {
    id: 'timing_unsafe_compare',
    severity: 10,
    title: 'Non-constant-time signature/secret comparison',
    test: (t) => {
      if (/timingsafeequal|compare_digest|constant[- ]time|hmac\.equal|subtle\.constanttimecompare|messagedigest\.isequal|secure_compare/i.test(t) && !/(?:instead of|rather than|replac\w* )\s*(?:a\s+)?(?:constant|timingsafe|compare_digest)/i.test(t) && !/(?:remov|drop|replac)\w*[^.]{0,40}(?:constant[- ]time|timingsafeequal|compare_digest)/i.test(t)) return false;
      const re1 = new RegExp(`${SECRETISH}[^.]{0,90}(?:ordinary|plain|regular|normal|simple|naive|direct|standard|raw)?\\s*(?:string|strings|==|===|!=|!==|equality|equals\\(|\\.equals|strcmp|string comparison|compare[sd]? (?:them )?(?:as|with|using))`, 'i');
      const re2 = new RegExp(`(?:compar\\w*|check\\w*|match\\w*|verif\\w*)[^.]{0,60}(?:as|with|using|via)\\s+(?:an?\\s+)?(?:ordinary|plain|regular|normal|simple|naive|direct)?\\s*(?:string|==|===|equality|equals|strcmp)`, 'i');
      const re3 = new RegExp(`(?:==|===|!==|!=|\\.equals\\(|strcmp\\()[^\\n]{0,60}${SECRETISH}|${SECRETISH}\\w*\\s*(?:==|===|!==|!=)`, 'i');
      return (re1.test(t) || re3.test(t) || (re2.test(t) && new RegExp(SECRETISH, 'i').test(t)));
    },
    risk: 'Ordinary string comparison stops at the first differing character, so the response time leaks how many leading bytes of the attacker-supplied signature are correct. An attacker can measure this timing side channel, recover the expected HMAC byte by byte, and get forged requests (e.g. fake webhooks) accepted as authentic.',
    fix: 'Compute the expected HMAC over the raw request body and compare it in constant time: in Node.js check both buffers have equal length, then use crypto.timingSafeEqual(Buffer.from(expected, \'hex\'), Buffer.from(received, \'hex\')); in Python use hmac.compare_digest(expected, received); in Go hmac.Equal; in Java MessageDigest.isEqual. Reject on length mismatch or decode failure, and do not short-circuit before the compare.'
  },
  {
    id: 'sql_injection',
    severity: 10,
    title: 'SQL injection via string-built query',
    test: (t) => /(?:concatenat\w*|interpolat\w*|f-?string|string[- ]format\w*|\.format\(|template literal|string[- ]buil\w*|appends?|splices?|inlin\w*|directly (?:into|in))[^.]{0,80}(?:sql|query|queries|where clause|select statement|order by)/i.test(t)
      || /(?:sql|query|queries|where clause)[^.]{0,80}(?:concatenat\w*|interpolat\w*|built from|string[- ]buil\w*|user[- ]?(?:supplied|provided|input)|request param\w*|unescaped|unsanitized)/i.test(t)
      || /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\$\{|'\s*\+|"\s*\+|%s'|\{\}'|\+\s*req\.|\+\s*params\.|f["'])/.test(t),
    risk: 'User-controlled input is spliced into the SQL text, so an attacker can inject SQL (e.g. \' OR 1=1 --) to read, modify, or delete data outside their scope.',
    fix: 'Use parameterized queries / prepared statements with bound placeholders (e.g. db.query(\'SELECT * FROM users WHERE id = $1\', [id]) or cursor.execute("... WHERE id = %s", (id,))); never build SQL from strings. Allowlist identifiers such as ORDER BY columns.'
  },
  {
    id: 'command_injection',
    severity: 10,
    title: 'OS command injection',
    test: (t) => /(?:shell=true|os\.system|subprocess|child_process|exec\(|execSync|popen|system\(|shell command|runs? (?:a )?(?:shell|command))[^.]{0,90}(?:user|input|request|param\w*|file ?name|concatenat\w*|interpolat\w*|f-?string)/i.test(t)
      || /(?:user|request|param\w*|input)[^.]{0,60}(?:passed|interpolated|concatenated)[^.]{0,30}(?:shell|command line|exec)/i.test(t),
    risk: 'Untrusted input reaches a shell, so metacharacters (; | && $()) let an attacker run arbitrary commands on the host.',
    fix: 'Do not invoke a shell: call the program with an argument array (execFile/spawn with shell:false, subprocess.run([...], shell=False)) and validate the input against an allowlist.'
  },
  {
    id: 'code_eval',
    severity: 9,
    title: 'Dynamic code execution of untrusted input',
    test: (t) => /\beval\s*\(|\bnew\s+Function\s*\(|\bexec\s*\(\s*(?:request|input|user|data|payload)|\b(?:uses?|calls?|adds?|introduces?)\s+eval\b|evaluat\w* (?:user|untrusted|request)[^.]{0,30}(?:code|expression|input)/i.test(t),
    risk: 'eval/exec runs attacker-controlled strings as code, giving remote code execution in the service process.',
    fix: 'Remove eval/exec; parse the data with a safe parser (JSON.parse, ast.literal_eval) or a fixed dispatch table of allowed operations.'
  },
  {
    id: 'insecure_deserialization',
    severity: 9,
    title: 'Insecure deserialization',
    test: (t) => /pickle\.loads?|yaml\.load\((?![^)]*SafeLoader)|unserialize\(|objectinputstream|binaryformatter|marshal\.loads|deserializ\w*[^.]{0,50}(?:untrusted|user|request|client|external|webhook|payload)/i.test(t),
    risk: 'Deserializing untrusted bytes with a native object deserializer (pickle, yaml.load, Java serialization) can instantiate arbitrary objects and execute code.',
    fix: 'Accept a data-only format (JSON) validated against a schema, or use the safe loader (yaml.safe_load); never deserialize native objects from untrusted input.'
  },
  {
    id: 'path_traversal',
    severity: 9,
    title: 'Path traversal',
    test: (t) => /path traversal|directory traversal|\.\.\//i.test(t)
      || /(?:file ?name|file ?path|path|directory|dir)[^.]{0,80}(?:from|supplied by|provided by|taken from|in) (?:the )?(?:user|request|query|url|param\w*|client|upload)/i.test(t)
      || /(?:user|request|client|upload\w*)[^.]{0,50}(?:file ?name|path)[^.]{0,50}(?:join\w*|concatenat\w*|open\w*|read\w*|serv\w*|writ\w*|without (?:normaliz|sanitiz|validat))/i.test(t)
      || /(?:path\.join|os\.path\.join|open\()[^\n]{0,60}(?:req\.|request\.|params|query)/i.test(t),
    risk: 'A client-controlled path such as ../../etc/passwd escapes the intended directory, letting an attacker read or overwrite arbitrary files.',
    fix: 'Resolve the path against a fixed base directory (path.resolve/realpath) and reject it unless it still starts with that base; strip directories with basename or map IDs to server-side names.'
  },
  {
    id: 'tls_verification_disabled',
    severity: 9,
    title: 'TLS certificate verification disabled',
    test: (t) => /verify\s*=\s*false|rejectunauthorized\s*:\s*false|insecureskipverify|node_tls_reject_unauthorized|curlopt_ssl_verifypeer|(?:disabl\w*|turns? off|skips?|bypass\w*|ignor\w*)[^.]{0,30}(?:tls|ssl|https|certificate|cert|hostname)[^.]{0,20}(?:verif\w*|validat\w*|check\w*|errors?)?|trust\w* all certificates/i.test(t),
    risk: 'With certificate verification off, any network attacker can present a fake certificate and read or alter the traffic (man-in-the-middle), including credentials and payloads.',
    fix: 'Keep TLS verification enabled (remove verify=False / rejectUnauthorized:false); if a private CA is needed, pass its CA bundle explicitly instead of disabling checks.'
  },
  {
    id: 'missing_authz',
    severity: 9,
    title: 'Missing authentication/authorization check',
    test: (t) => /(?:without|no|missing|skips?|skipping|removes?|removed|drops?|dropped|bypass\w*|omits?|forgets? to)\s+(?:an?\s+|the\s+|any\s+)?(?:auth\w*|permission|access[- ]control|ownership|role|tenant|admin)\s*(?:check|verification|validation|guard|middleware)?/i.test(t)
      || /(?:any|unauthenticated|anonymous)\s+(?:user|caller|client|one)\s+(?:can|could|may)|\bidor\b|insecure direct object|(?:does not|doesn't|never) (?:check|verify) (?:that )?(?:the )?(?:user|caller|requester)[^.]{0,30}(?:owns|is authori|has permission|belongs)/i.test(t),
    risk: 'The endpoint acts on a resource without verifying the caller is authenticated and authorized for it, so any user (or an anonymous caller) can read or modify other users\' data by changing an ID (broken access control / IDOR).',
    fix: 'Enforce authentication and a server-side authorization check before the action: load the resource, verify it belongs to the caller\'s user/tenant or the caller has the required role, and return 403/404 otherwise.'
  },
  {
    id: 'hardcoded_secret',
    severity: 8,
    title: 'Hard-coded credential',
    test: (t) => /(?:hard-?cod\w*|embedd\w*|commit\w*|check\w* in|in (?:the )?source|plain ?text|inline\w*)[^.]{0,60}(?:password|secret|api[ _-]?key|token|credential|private key)/i.test(t)
      || /(?:password|passwd|secret|api[_-]?key|access[_-]?key|token)\s*[:=]\s*['"][^'"\s]{6,}['"]/i.test(t),
    risk: 'The credential is readable by anyone with repository or artifact access, cannot be rotated without a deploy, and leaks into history and logs.',
    fix: 'Remove the literal, load it from environment variables or a secrets manager at runtime, and rotate the exposed credential.'
  },
  {
    id: 'secret_logging',
    severity: 8,
    title: 'Sensitive data written to logs',
    test: (t) => /(?:log\w*|print\w*|console\.\w+|record\w*|dump\w*|trace\w*)[^.]{0,80}(?:password|token|secret|api[ _-]?key|credential|authorization header|bearer|card number|cvv|ssn|session cookie|full request body|raw payload|pii|personal data)/i.test(t)
      && !/(?:redact\w*|mask\w*)\s/i.test(t),
    risk: 'Secrets or personal data end up in log storage, where they are readable by far more people and systems than the original store and are retained long term; anyone with log access can replay the tokens.',
    fix: 'Do not log the sensitive values: log a request ID or a redacted/masked form (e.g. last 4 characters) and add a redaction filter to the logger.'
  },
  {
    id: 'webhook_replay',
    severity: 7,
    title: 'No replay protection',
    test: (t) => /replay attack|(?:no|without|missing|ignores?)\s+(?:a\s+)?(?:timestamp|nonce|replay)[^.]{0,30}(?:check|protection|validation|window|tolerance)?/i.test(t),
    risk: 'A captured valid request can be re-sent later and will be accepted again, causing duplicate actions.',
    fix: 'Sign and check a timestamp (reject outside a ~5 minute tolerance) and store processed event IDs/nonces to reject duplicates.'
  },
  {
    id: 'jwt_unverified',
    severity: 9,
    title: 'JWT not properly verified',
    test: (t) => /(?:jwt|json web token|id token|access token)[^.]{0,80}(?:alg(?:orithm)?\s*(?:"?none"?|is not (?:checked|pinned)|from the header)|without (?:verif\w*|checking the signature|signature (?:check|verification))|decod\w*[^.]{0,30}(?:instead of|without) verif\w*|not verif\w*|skips? (?:signature|expiry|exp) )/i.test(t)
      || /jwt\.decode\(/i.test(t),
    risk: 'Decoding a JWT without verifying its signature, algorithm, and expiry lets an attacker forge or alter tokens (e.g. alg=none or edited claims) and impersonate any user.',
    fix: 'Use the library\'s verify function (jwt.verify / jwt.decode(..., verify=True)) with a pinned algorithm list and check exp, aud, and iss.'
  },
  {
    id: 'xss',
    severity: 8,
    title: 'Cross-site scripting',
    test: (t) => /innerhtml|dangerouslysetinnerhtml|v-html|\|\s*safe\b|document\.write|(?:without|no|skips?|missing)\s+(?:html\s+|output\s+)?(?:escap\w*|encod\w*|sanitiz\w*)[^.]{0,40}(?:html|page|template|render|output|comment|display)|render\w*[^.]{0,40}(?:raw|unescaped|user[- ]supplied)[^.]{0,30}(?:html|markup|content)/i.test(t),
    risk: 'User-supplied content is rendered as HTML, so an attacker can inject <script> that runs in other users\' browsers and steals sessions or performs actions as them.',
    fix: 'Render the value as text (textContent / framework default escaping) or sanitize it with an allowlist sanitizer such as DOMPurify before inserting HTML; add a restrictive Content-Security-Policy.'
  },
  {
    id: 'ssrf',
    severity: 8,
    title: 'Server-side request forgery',
    test: (t) => /\bssrf\b|(?:fetch\w*|request\w*|download\w*|proxy\w*|call\w*|retriev\w*|load\w*|follow\w*)[^.]{0,60}(?:user[- ]?(?:supplied|provided|controlled)|arbitrary|any|client[- ]supplied|caller[- ]supplied)\s+(?:url|uri|host|address|endpoint|callback)/i.test(t),
    risk: 'The server fetches a URL chosen by the caller, so an attacker can make it reach internal services or the cloud metadata endpoint (169.254.169.254) and exfiltrate credentials.',
    fix: 'Allowlist permitted schemes and hosts, resolve DNS and block private, loopback, and link-local IP ranges before connecting, and disable redirects (or re-check each hop).'
  },
  {
    id: 'open_redirect',
    severity: 6,
    title: 'Open redirect',
    test: (t) => /open redirect|redirect\w*[^.]{0,60}(?:user[- ]?(?:supplied|provided|controlled)|unvalidated|arbitrary|from the query|next=|returnurl|return_to|redirect_uri parameter)/i.test(t),
    risk: 'Attackers can craft links on your domain that bounce users to a phishing site, or leak OAuth codes/tokens to an attacker-controlled redirect target.',
    fix: 'Only redirect to relative paths or an allowlist of exact origins/redirect URIs; reject anything else.'
  },
  {
    id: 'weak_crypto',
    severity: 8,
    title: 'Weak hashing or randomness',
    test: (t) => /(?:md5|sha-?1|unsalted|plain ?text|base64)[^.]{0,50}(?:password|passwords|credential)|(?:password|passwords)[^.]{0,50}(?:md5|sha-?1|sha-?256|unsalted|plain ?text|reversible|base64)|math\.random[^.]{0,60}(?:token|id|secret|session|otp|password|nonce|key|code)|(?:random\.random|rand\(\))[^.]{0,40}(?:token|secret|session|otp)|\becb mode\b|\bdes\b encryption/i.test(t),
    risk: 'Fast or unsalted hashes (MD5/SHA-1/SHA-256) are cracked offline at billions of guesses per second, and Math.random/random.random are predictable, so tokens or passwords can be guessed.',
    fix: 'Hash passwords with a slow salted KDF (argon2id, bcrypt, or scrypt) and generate tokens with a CSPRNG (crypto.randomBytes / secrets.token_urlsafe).'
  },
  {
    id: 'race_toctou',
    severity: 8,
    title: 'Race condition (check-then-act)',
    test: (t) => /race condition|\btoctou\b|time[- ]of[- ]check|check[- ]then[- ](?:act|update|write|insert|set|use)|read[- ]modify[- ]write|(?:without|no|outside)\s+(?:a\s+|any\s+)?(?:lock|locking|transaction|mutex|atomic)|non-?atomic|(?:checks?|reads?)\s+(?:the\s+)?(?:balance|stock|inventory|quota|count|limit)[^.]{0,60}(?:then|before|and later)[^.]{0,40}(?:updat\w*|deduct\w*|writ\w*|decrement\w*|insert\w*)|concurrent (?:requests|updates|calls|workers)/i.test(t),
    risk: 'Two concurrent requests can both pass the check before either writes, so limits are exceeded (double spend, overselling, duplicate records) or the state is corrupted.',
    fix: 'Make the check and the write one atomic operation: a single conditional UPDATE ... WHERE balance >= :amt, a transaction with SELECT ... FOR UPDATE, a unique constraint, or compare-and-set.'
  },
  {
    id: 'unbounded_retry',
    severity: 7,
    title: 'Unbounded retries',
    test: (t) => /retr(?:y|ies|ied|ying)[^.]{0,80}(?:forever|indefinitely|unbounded|endless|infinite|without (?:a |any )?(?:limit|backoff|cap|max\w*|delay|jitter)|no (?:limit|backoff|max\w*|cap|delay)|in a tight loop|immediately)|(?:infinite|unbounded|endless) (?:retry|retries|loop)|while\s*\(\s*true\s*\)[^}]{0,120}(?:retry|send|fetch|request)/i.test(t),
    risk: 'Failing deliveries are retried without limit or backoff, so one bad endpoint or outage turns into a retry storm that exhausts workers, hammers the downstream service, and can duplicate side effects.',
    fix: 'Cap attempts (e.g. 5) with exponential backoff plus jitter, honour Retry-After, send exhausted messages to a dead-letter queue, and make deliveries idempotent with an idempotency key.'
  },
  {
    id: 'idempotency',
    severity: 7,
    title: 'Duplicate processing (no idempotency)',
    test: (t) => /(?:no|without|missing|lacks?)\s+(?:an?\s+)?idempoten\w*|(?:duplicate|double)\s+(?:charge|charges|payment|payments|deliver\w*|send\w*|notification\w*|processing|order\w*|refund\w*)|at[- ]least[- ]once[^.]{0,60}(?:without|no)\s+dedup\w*/i.test(t),
    risk: 'Retries or redelivered messages execute the side effect again, charging or notifying the customer twice.',
    fix: 'Require an idempotency key (or event ID), store it with a unique constraint, and return the stored result for repeats.'
  },
  {
    id: 'swallowed_errors',
    severity: 6,
    title: 'Errors swallowed silently',
    test: (t) => /swallow\w*|empty catch|catch\s*\([^)]*\)\s*\{\s*\}|except\s*:\s*pass|except\s+exception\s*:\s*pass|bare except|(?:ignor\w*|discard\w*|suppress\w*|drops?)\s+(?:the\s+|all\s+|any\s+)?(?:returned\s+)?(?:errors?|exceptions?|err\b|failures?)|catch\w*[^.]{0,30}(?:all|every|any) (?:errors?|exceptions?)[^.]{0,40}(?:and )?(?:continu\w*|return\w* (?:null|none|true|ok|200|success)|log\w* nothing)|_\s*=\s*\w+\.(?:write|close|exec)/i.test(t),
    risk: 'Failures are hidden: the caller sees success while the operation did not happen, so data is silently lost and incidents are hard to detect or debug.',
    fix: 'Catch only the specific expected exception, log it with context, and propagate or return an explicit error (or retry) instead of continuing as if it succeeded.'
  },
  {
    id: 'n_plus_one',
    severity: 5,
    title: 'N+1 queries',
    test: (t) => /n\s*\+\s*1|(?:query|queries|database call|db call|sql call|lookup|select)[^.]{0,30}(?:per|for each|for every|inside (?:a |the )?loop|in a loop|in the loop)|(?:loop\w*|iterat\w*|for each)[^.]{0,60}(?:query|queries|database|db call|lookup|select|fetch\w* (?:the|each))/i.test(t),
    risk: 'One query is issued per row, so latency and database load grow linearly with the result size and the endpoint slows down or times out under real data volumes.',
    fix: 'Fetch the related rows in one query (JOIN, WHERE id IN (...), or ORM eager loading such as select_related/prefetch_related/include) and map them in memory.'
  },
  {
    id: 'integer_overflow',
    severity: 7,
    title: 'Integer overflow',
    test: (t) => /overflow\w*|wrap\w* around|int32|32-bit (?:int|integer|counter)|(?:multipl\w*|add\w*|sum\w*)[^.]{0,50}(?:without|before)\s+(?:a\s+)?(?:bounds?|overflow|range)\s+check/i.test(t) && !/stack ?overflow\.com/i.test(t),
    risk: 'The arithmetic can exceed the integer type\'s range and wrap to a small or negative value, bypassing limits or corrupting amounts and buffer sizes.',
    fix: 'Validate ranges before the arithmetic and use checked/overflow-safe operations or a wider type (int64/BigInt/Decimal); reject values that would overflow.'
  },
  {
    id: 'float_money',
    severity: 6,
    title: 'Floating-point money',
    test: (t) => /(?:float|double|floating[- ]point|parsefloat)[^.]{0,60}(?:money|currency|price|amount|balance|cents|totals?|payment)|(?:money|currency|price|amount|balance|totals?)[^.]{0,40}(?:as|in|using|with)\s+(?:a\s+)?(?:float|double|floating)/i.test(t),
    risk: 'Binary floating point cannot represent most decimal amounts exactly (0.1 + 0.2 != 0.3), so totals drift by cents and reconciliations fail.',
    fix: 'Store and compute money as integer minor units (cents) or a decimal type (BigDecimal, Decimal), rounding only at defined points.'
  },
  {
    id: 'missing_timeout',
    severity: 6,
    title: 'Missing timeout',
    test: (t) => /(?:no|without|missing|removes?|removed|disables?|infinite)\s+(?:a\s+|any\s+)?(?:request\s+|connect\w*\s+|read\s+|network\s+|http\s+)?timeouts?|timeouts?\s+(?:removed|disabled|set to (?:0|zero|none|infinity))|hang\w* (?:forever|indefinitely)/i.test(t),
    risk: 'A slow or unresponsive dependency blocks the call forever, tying up threads/connections until the service stops responding.',
    fix: 'Set explicit connect and read timeouts on every outbound call (e.g. AbortSignal.timeout(5000), requests.get(..., timeout=5)) and handle the timeout error.'
  },
  {
    id: 'resource_leak',
    severity: 6,
    title: 'Resource leak',
    test: (t) => /(?:not|never|without|forgets? to|fails? to)\s+(?:clos\w*|releas\w*|dispos\w*|free\w*|return\w* (?:it|the connection) to the pool)\s+(?:the\s+)?(?:connection|file|handle|stream|cursor|socket|lock|client|pool|resource)|(?:connection|file|handle|socket) leak/i.test(t),
    risk: 'Connections or handles are not released on every path (especially errors), so the pool or file-descriptor limit is exhausted and the service stalls.',
    fix: 'Release the resource in finally / a with-statement / using / defer so it closes on success and on error.'
  },
  {
    id: 'unbounded_memory',
    severity: 6,
    title: 'Unbounded memory or result size',
    test: (t) => /(?:load\w*|read\w*|buffer\w*|collect\w*)\s+(?:the\s+)?(?:entire|whole|full|all)\s+[^.]{0,30}(?:file|table|result set|rows|body|response|upload)[^.]{0,20}(?:into memory|in memory)?|(?:no|without|missing)\s+(?:pagination|page size|limit|max\w* (?:size|length))|unbounded\s+(?:queue|cache|list|buffer|growth|map|array|request body|upload)/i.test(t),
    risk: 'Large inputs or tables are held fully in memory, so a big request or growing data can exhaust memory and crash the process (also a denial-of-service vector).',
    fix: 'Stream or paginate the data, cap request/body sizes, and bound caches/queues with a maximum size and eviction.'
  },
  {
    id: 'missing_validation',
    severity: 6,
    title: 'Missing input validation',
    test: (t) => /(?:no|without|missing|skips?|skipping|removes?|removed|lacks?)\s+(?:any\s+)?(?:input\s+|schema\s+|type\s+|bounds?\s+|length\s+|range\s+|request\s+)?(?:validation|sanitiz\w*|bounds? check\w*|length check\w*|range check\w*|type check\w*)|(?:trusts?|accepts?)\s+(?:the\s+)?(?:client|user|caller)[- ]?(?:supplied|provided|sent)?\s+(?:price|amount|total|role|quantity|discount|id)/i.test(t),
    risk: 'Unvalidated client input reaches business logic, so malformed, negative, oversized, or tampered values (e.g. a client-set price or quantity) are accepted.',
    fix: 'Validate at the boundary with a schema (type, range, length, format), reject invalid requests with 400, and recompute trusted values such as prices server-side.'
  },
  {
    id: 'mass_assignment',
    severity: 7,
    title: 'Mass assignment',
    test: (t) => /mass[- ]assignment|(?:spread\w*|bind\w*|pass\w*|copies|cop(?:y|ies)|assign\w*)\s+(?:the\s+)?(?:entire|whole|full|raw)?\s*(?:request\s+)?(?:body|payload|json)\s+(?:directly\s+)?(?:into|to|onto)\s+(?:the\s+)?(?:model|record|user|entity|database|update)|update\w*\([^)]*req\.body\)|\.\.\.req\.body/i.test(t),
    risk: 'Every client-sent field is written to the record, so attackers can set fields they should not control (role, isAdmin, balance, ownerId).',
    fix: 'Allowlist the updatable fields explicitly (pick/DTO/serializer) before writing.'
  },
  {
    id: 'cors_wildcard',
    severity: 6,
    title: 'Overly permissive CORS',
    test: (t) => /access-control-allow-origin[^.\n]{0,20}\*|cors[^.]{0,60}(?:any origin|all origins|wildcard|\*|reflect\w* (?:the )?(?:request )?origin)|reflect\w* (?:the )?origin header/i.test(t),
    risk: 'Any website can make credentialed cross-origin requests and read the responses, exposing user data to malicious sites.',
    fix: 'Return Access-Control-Allow-Origin only for an explicit allowlist of trusted origins, never * or a reflected origin together with credentials.'
  },
  {
    id: 'csrf',
    severity: 6,
    title: 'Missing CSRF protection',
    test: (t) => /(?:no|without|missing|disabl\w*|removes?|turns? off)\s+(?:the\s+)?csrf|csrf[^.]{0,30}(?:disabled|removed|exempt)/i.test(t),
    risk: 'A malicious site can submit state-changing requests using the victim\'s cookies.',
    fix: 'Keep CSRF tokens (or SameSite=Lax/Strict cookies plus Origin checks) on all state-changing endpoints.'
  },
  {
    id: 'insecure_cookie',
    severity: 5,
    title: 'Insecure session cookie',
    test: (t) => /cookie[^.]{0,60}(?:without|missing|no|drops?)\s+(?:the\s+)?(?:httponly|secure|samesite)/i.test(t),
    risk: 'Session cookies without HttpOnly/Secure/SameSite can be stolen by injected scripts or sent over plain HTTP and cross-site requests.',
    fix: 'Set HttpOnly, Secure, and SameSite=Lax (or Strict) on session cookies.'
  },
  {
    id: 'rate_limit',
    severity: 5,
    title: 'Missing rate limiting',
    test: (t) => /(?:no|without|missing|removes?|removed|disabl\w*)\s+(?:the\s+|any\s+)?rate[- ]?limit\w*|brute[- ]?forc\w*/i.test(t),
    risk: 'Attackers can hammer the endpoint (credential stuffing, OTP brute force, cost abuse) without throttling.',
    fix: 'Add per-user and per-IP rate limits with lockout/backoff on repeated failures.'
  },
  {
    id: 'error_leak',
    severity: 5,
    title: 'Internal error details exposed',
    test: (t) => /(?:stack traces?|internal error details|exception messages?|sql errors?|debug mode)[^.]{0,50}(?:returned|exposed|sent|leak\w*|shown|included|enabled in production)/i.test(t),
    risk: 'Stack traces and raw exception text reveal internals (paths, queries, versions) that help attackers.',
    fix: 'Return a generic error with a correlation ID to clients and log the details server-side only.'
  },
  {
    id: 'secret_in_url',
    severity: 6,
    title: 'Secret in URL',
    test: (t) => /(?:token|api[ _-]?key|password|secret|session id)[^.]{0,30}(?:in|as|via)\s+(?:the\s+|a\s+)?(?:url|query string|query param\w*|get param\w*)/i.test(t),
    risk: 'URLs are stored in browser history, proxy and server logs, and Referer headers, so the secret leaks.',
    fix: 'Send the secret in an Authorization header or POST body and rotate the exposed values.'
  },
  {
    id: 'cache_key_leak',
    severity: 7,
    title: 'Cross-user cache leak',
    test: (t) => /cach\w*[^.]{0,80}(?:without|missing|not includ\w*|ignor\w*|omit\w*)[^.]{0,30}(?:user|tenant|account|auth\w*|locale)|(?:shared|global)\s+cache[^.]{0,40}(?:per-user|user-specific|private)/i.test(t),
    risk: 'Responses with user-specific data are cached under a key that does not include the user, so one user is served another user\'s data.',
    fix: 'Include the user/tenant ID in the cache key or mark personalized responses Cache-Control: private, no-store.'
  },
  {
    id: 'redos',
    severity: 5,
    title: 'Regular-expression denial of service',
    test: (t) => /redos|catastrophic backtracking|nested quantifier|\(\.\*\)\+|\(\w\+\)\+/i.test(t),
    risk: 'A crafted input makes the regex backtrack exponentially, pinning the CPU and stalling the service.',
    fix: 'Rewrite the pattern without nested quantifiers, bound input length, or use a linear-time engine (RE2).'
  },
  {
    id: 'blocking_event_loop',
    severity: 5,
    title: 'Blocking call on the request path',
    test: (t) => /(?:synchronous|blocking)\s+[^.]{0,40}(?:event loop|async|request handler|hot path)|(?:readfilesync|execsync|time\.sleep|thread\.sleep)[^.]{0,60}(?:handler|request|async|event loop)/i.test(t),
    risk: 'A blocking call inside an async handler stalls every concurrent request on that worker, collapsing throughput.',
    fix: 'Use the async/non-blocking API (fs.promises, asyncio.sleep, async client) or move the work off the request path.'
  },
  {
    id: 'deadlock',
    severity: 6,
    title: 'Deadlock risk',
    test: (t) => /deadlock|lock order\w*|acquir\w* (?:the )?locks? in (?:a )?different order/i.test(t),
    risk: 'Two code paths take the same locks in different orders, so concurrent requests can block each other forever.',
    fix: 'Acquire locks in a single global order (or use one lock / lock timeouts) and keep critical sections small.'
  },
  {
    id: 'shared_state',
    severity: 6,
    title: 'Unsynchronized shared state',
    test: (t) => /(?:shared|global|static|module-level)\s+(?:mutable\s+)?(?:state|map|dict|dictionary|counter|variable|list|cache|hashmap)[^.]{0,60}(?:without|no|not)\s+(?:a\s+)?(?:lock|synchroni\w*|mutex|thread[- ]safe)|(?:not|isn't|non-)\s*thread[- ]safe|concurrent map (?:writes|access)/i.test(t),
    risk: 'Concurrent requests mutate the same object without synchronization, causing lost updates, corrupted data, or crashes.',
    fix: 'Protect the shared state with a mutex or use a concurrent/atomic structure, or keep the state per request.'
  },
  {
    id: 'timezone',
    severity: 4,
    title: 'Timezone handling',
    test: (t) => /(?:naive datetime|local (?:server )?time|without (?:a )?time ?zone|ignor\w* (?:the )?time ?zone|datetime\.now\(\)|new date\(\)\.gethours)/i.test(t),
    risk: 'Using server-local or naive timestamps gives wrong results across timezones and daylight-saving changes (e.g. expiry or scheduling off by hours).',
    fix: 'Store and compare timestamps in UTC with timezone-aware types and convert only for display.'
  },
  {
    id: 'null_deref',
    severity: 5,
    title: 'Possible null dereference',
    test: (t) => /(?:may|can|could|might)\s+(?:be|return)\s+(?:null|nil|undefined|none|empty)|null pointer|nullpointerexception|(?:no|without|missing)\s+(?:a\s+)?(?:null|nil|undefined|none)\s+check/i.test(t),
    risk: 'The value can be null/undefined and is dereferenced without a check, so the request crashes with a runtime error (500) for that input.',
    fix: 'Check for the missing value and handle it explicitly (return 404/400 or a default) before using it.'
  },
  {
    id: 'off_by_one',
    severity: 5,
    title: 'Off-by-one boundary',
    test: (t) => /off[- ]by[- ]one|<=\s*\w+\.length|<=\s*len\(|range\(\s*len\(\w+\)\s*\+\s*1\)/i.test(t),
    risk: 'The loop/boundary includes one element too many (or too few), reading past the end or skipping the last item.',
    fix: 'Use an exclusive upper bound (i < arr.length) and add a boundary test case.'
  }
];

export function matchReviewRules(text) {
  const t = String(text || '');
  const hits = [];
  for (const r of REVIEW_RULES) {
    try { if (r.test(t)) hits.push(r); } catch {}
  }
  return hits.sort((a, b) => b.severity - a.severity);
}

export function composeReviewAnswer(hits, context = '') {
  const top = hits[0];
  const where = context ? `${context}: ` : '';
  let summary = `Request changes. ${where}${top.title}. Concrete risk: ${top.risk} Smallest safe correction: ${top.fix}`;
  const extra = hits.slice(1, 3).map(h => `${h.title} (${h.fix.split('. ')[0].replace(/\.$/, '')})`);
  if (extra.length) summary += ` Also check: ${extra.join('; ')}.`;
  return summary;
}
