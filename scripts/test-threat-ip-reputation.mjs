/**
 * THREAT_IP_REPUTATION_GENERAL regressions, from the Wave-4 rejection of #7928 praman-threat-ip
 * and from a live probe of 45.33.32.156:
 *
 *   - an IPv6 address in a prose question was answered "No public IPv4 supplied";
 *   - the verdict was CLEAN while the summary reported SHODAN_EXPOSED_CVES:138;
 *   - the summary carried an em dash.
 *
 * The pure checks run offline. The live checks only assert the shape of the answer, so the suite
 * still passes when a feed is down: a feed that did not answer must never be reported as clean.
 */
import { extractIp, isPublicIp, classifyIpReputation, composeIpSummary } from '../src/intelligence/ip-reputation.mjs';
import { checkThreatIpReputation } from '../src/intelligence/catalog-expansion-intents.mjs';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    const detail = await fn();
    passed += 1;
    console.log(`PASS ${name}${detail ? ` -> ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name} -> ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const DASHES = /[\u2013\u2014]/;

await check('finds an IPv4 address in a prose question', () => {
  const r = extractIp('Is 45.33.32.156 malicious? Check its reputation.');
  assert(r?.ip === '45.33.32.156' && r.version === 4, JSON.stringify(r));
  return r.ip;
});

await check('finds an IPv6 address in a prose question', () => {
  const r = extractIp('Check the reputation of 2606:4700:4700::1111 for me.');
  assert(r?.ip === '2606:4700:4700::1111' && r.version === 6, JSON.stringify(r));
  const bracketed = extractIp('scan [2606:4700:4700::1111]:443 and report');
  assert(bracketed?.ip === '2606:4700:4700::1111', `bracketed form read as ${JSON.stringify(bracketed)}`);
  return 'plain and bracketed';
});

await check('prefers the routable address when a prompt names both', () => {
  const r = extractIp('the host at 10.0.0.5 connects out to 45.33.32.156');
  assert(r?.ip === '45.33.32.156', JSON.stringify(r));
  return r.ip;
});

await check('does not invent an address out of a version string', () => {
  assert(extractIp('release 1.2.3.4.5 shipped') === null, 'a five-part version was read as an IP');
  assert(extractIp('build 999.1.1.1 failed') === null, 'an out-of-range octet was read as an IP');
  assert(extractIp('no address here at all') === null, 'text without an address produced one');
  return 'version strings rejected';
});

await check('classifies reserved and public addresses', () => {
  const reserved = ['10.0.0.1', '192.168.1.1', '127.0.0.1', '169.254.1.1', '172.16.5.5', '100.64.0.1', '224.0.0.1', '255.255.255.255', '::1', 'fe80::1', 'fc00::1', '2001:db8::1'];
  for (const ip of reserved) assert(isPublicIp(ip) === false, `${ip} was treated as public`);
  const open = ['45.33.32.156', '8.8.8.8', '2606:4700:4700::1111', '::ffff:8.8.8.8'];
  for (const ip of open) assert(isPublicIp(ip) === true, `${ip} was treated as reserved`);
  return `${reserved.length} reserved, ${open.length} public`;
});

await check('exposure is not stamped CLEAN', () => {
  const r = classifyIpReputation({ feodo: false, greynoise: { classification: null }, shodan: { vulns: new Array(138).fill('CVE-2020-0000'), ports: [22, 80, 123, 31337] }, geo: null });
  assert(r.verdict === 'EXPOSED', `verdict was ${r.verdict}`);
  assert(r.malicious === false && r.maliciousness_confirmed === false, 'exposure was reported as maliciousness');
  assert(r.exposed_cves === 138, `exposed_cves was ${r.exposed_cves}`);
  return `${r.verdict} with ${r.exposed_cves} CVEs, malicious=${r.malicious}`;
});

await check('a confirmed source is FLAGGED', () => {
  const feodo = classifyIpReputation({ feodo: true, greynoise: null, shodan: null, geo: null });
  assert(feodo.verdict === 'FLAGGED' && feodo.malicious === true, `feodo verdict was ${feodo.verdict}`);
  const greynoise = classifyIpReputation({ feodo: false, greynoise: { classification: 'malicious' }, shodan: null, geo: null });
  assert(greynoise.verdict === 'FLAGGED' && greynoise.malicious === true, `greynoise verdict was ${greynoise.verdict}`);
  return 'FeodoTracker and GreyNoise both flag';
});

await check('an anonymiser without a malicious listing is SUSPICIOUS, not FLAGGED', () => {
  const r = classifyIpReputation({ feodo: false, greynoise: { classification: 'unknown' }, shodan: null, geo: { security: { is_tor: true } } });
  assert(r.verdict === 'SUSPICIOUS', `verdict was ${r.verdict}`);
  assert(r.malicious === false && r.anonymizer === true, 'a Tor exit was reported as confirmed malicious');
  return r.verdict;
});

await check('nothing found anywhere is CLEAN', () => {
  const r = classifyIpReputation({ feodo: false, greynoise: { classification: null }, shodan: { vulns: [], ports: [] }, geo: { security: { is_tor: false, is_proxy: false } } });
  assert(r.verdict === 'CLEAN' && r.signals.length === 0, `verdict=${r.verdict} signals=${JSON.stringify(r.signals)}`);
  return r.verdict;
});

await check('the summary says what exposure is and is not', () => {
  const classification = classifyIpReputation({ feodo: false, greynoise: { classification: null }, shodan: { vulns: new Array(138).fill('CVE-2020-0000'), ports: [22, 80] }, geo: null });
  const summary = composeIpSummary({ ip: '45.33.32.156', classification, feedsAnswered: ['FeodoTracker C2 blocklist', 'GreyNoise community', 'Shodan InternetDB'], feedsUnavailable: [], country: 'United States', asn: '63949' });
  assert(/exposure, not proof that the host is hostile/i.test(summary), summary);
  assert(/Feeds checked: FeodoTracker C2 blocklist, GreyNoise community, Shodan InternetDB/.test(summary), summary);
  assert(!DASHES.test(summary), 'the summary carries a dash');
  return summary.slice(0, 90);
});

await check('an unavailable feed is named, not hidden', () => {
  const classification = classifyIpReputation({ feodo: null, greynoise: null, shodan: { vulns: [], ports: [] }, geo: { country: 'United States' } });
  const summary = composeIpSummary({ ip: '8.8.8.8', classification, feedsAnswered: ['Shodan InternetDB'], feedsUnavailable: ['FeodoTracker C2 blocklist', 'GreyNoise community'], country: 'United States', asn: null });
  assert(/Unavailable this call: FeodoTracker C2 blocklist, GreyNoise community\./.test(summary), summary);
  return 'unavailable feeds stated';
});

await check('the handler answers a reserved address without a lookup', async () => {
  const r = await checkThreatIpReputation({ ip: '192.168.1.10' });
  assert(r.ok === true, `ok was ${r.ok}`);
  assert(r.verdict === 'PRIVATE_OR_RESERVED', `verdict was ${r.verdict}`);
  assert(/private/i.test(r.summary), r.summary);
  assert(!DASHES.test(r.summary), 'the summary carries a dash');
  return r.verdict;
});

await check('the handler refuses a question with no address', async () => {
  const r = await checkThreatIpReputation({ question: 'Is this host malicious?' });
  assert(r.ok === false, `ok was ${r.ok}`);
  assert(/IPv4 or IPv6/.test(r.summary), r.summary);
  return 'no address, no verdict';
});

await check('the handler reads the address out of a prose question', async () => {
  const r = await checkThreatIpReputation({ question: 'Is 45.33.32.156 malicious? Check its reputation.' });
  assert(r.ok === true, `ok was ${r.ok}`);
  assert(r.ip === '45.33.32.156', `ip was ${r.ip}`);
  assert(!DASHES.test(`${r.summary}${r.explanation}${r.answer}${r.reason}`), 'a dash reached the answer');
  // Live feeds: assert the shape, not the verdict, so an outage does not fail the suite.
  assert(['FLAGGED', 'EXPOSED', 'SUSPICIOUS', 'CLEAN'].includes(r.verdict), `verdict was ${r.verdict}`);
  if (r.verdict === 'CLEAN') assert(r.exposed_cves === 0 && r.open_ports.length === 0, 'CLEAN was returned with exposure signals');
  assert(Array.isArray(r.feeds_answered) && r.feeds_answered.length > 0, 'no feed was recorded as answering');
  return `${r.verdict} from ${r.feeds_answered.length} feeds`;
});

await check('the handler reads an IPv6 address out of a prose question', async () => {
  const r = await checkThreatIpReputation({ question: 'Check the reputation of 2606:4700:4700::1111 for me.' });
  assert(r.ok === true, `ok was ${r.ok}: ${r.summary}`);
  assert(r.ip === '2606:4700:4700::1111', `ip was ${r.ip}`);
  assert(r.ip_version === 6, `ip_version was ${r.ip_version}`);
  assert(!/No public IPv4 supplied/.test(r.summary), r.summary);
  return `${r.verdict} for ${r.ip}`;
});

console.log(`\n${passed}/${passed + failed} threat ip reputation checks passed`);
if (failed > 0) process.exit(1);
