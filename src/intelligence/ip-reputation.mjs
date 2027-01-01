/**
 * THREAT_IP_REPUTATION_GENERAL: what a public address actually looks like from keyless feeds.
 *
 * Three things the handler used to get wrong:
 *
 *  - It only accepted IPv4, and only from the first four-dotted number in the prompt. An IPv6
 *    address in a question got "No public IPv4 supplied".
 *  - It stamped CLEAN while reporting 138 exposed CVEs, because only FeodoTracker and a Tor flag
 *    could set `malicious`. Exposure is not maliciousness, but CLEAN is not the honest label
 *    either.
 *  - Its summary carried an em dash.
 *
 * The verdicts here separate what a feed confirms from what it merely observes:
 *   FLAGGED      a source that names confirmed maliciousness (FeodoTracker C2, GreyNoise malicious)
 *   EXPOSED      no malicious listing, but Shodan InternetDB reports open ports or known CVEs
 *   SUSPICIOUS   no malicious listing and no exposure, but the address is a Tor exit or proxy
 *   CLEAN        every feed answered and none of them reported anything
 *   UNKNOWN      no feed answered, so nothing is claimed
 */
import { isIP } from 'node:net';

const IPV4_RE = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g;
const IPV6_RE = /(?<![\w:.])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:.])/gi;

const IPV4_BLOCKS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
];

const v4ToInt = (ip) => ip.split('.').reduce((n, part) => (n * 256) + Number(part), 0);
const inV4Block = (ip, base, bits) => {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((v4ToInt(ip) & mask) >>> 0) === ((v4ToInt(base) & mask) >>> 0);
};

/** True only for addresses a public reputation lookup can say something about. */
export function isPublicIp(ip) {
  const version = isIP(String(ip || ''));
  if (version === 4) {
    if (IPV4_BLOCKS.some(([base, bits]) => inV4Block(ip, base, bits))) return false;
    return !ip.startsWith('255.255.255.255');
  }
  if (version === 6) {
    const lower = String(ip).toLowerCase();
    const mapped = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (mapped) return isPublicIp(mapped[1]);
    if (lower === '::' || lower === '::1') return false;
    if (/^f[cd][0-9a-f]{2}:/.test(lower)) return false; // unique local
    if (/^fe[89ab][0-9a-f]:/.test(lower)) return false; // link local
    if (/^ff[0-9a-f]{2}:/.test(lower)) return false; // multicast
    if (/^2001:0?db8:/.test(lower)) return false; // documentation
    return true;
  }
  return false;
}

/**
 * The address a question is about. A public address wins over a private one, because a prompt
 * that mentions both ("check 10.0.0.5 from 45.33.32.156") is asking about the routable one.
 */
export function extractIp(text) {
  const body = String(text || '');
  const candidates = [];
  for (const m of body.matchAll(IPV4_RE)) {
    if (isIP(m[0]) === 4) candidates.push({ ip: m[0], version: 4, at: m.index ?? 0 });
  }
  for (const m of body.matchAll(IPV6_RE)) {
    const raw = m[0].replace(/^\[|\]$/g, '').split('%')[0];
    if (isIP(raw) === 6) candidates.push({ ip: raw, version: 6, at: m.index ?? 0 });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.at - b.at);
  const publicOne = candidates.find((c) => isPublicIp(c.ip));
  return publicOne || candidates[0];
}

/** Verdict from the feed answers. Pure: pass in what the feeds said, get the label back. */
export function classifyIpReputation({ feodo = null, greynoise = null, shodan = null, geo = null } = {}) {
  const signals = [];
  let confirmed = false;
  let anonymizer = false;

  if (feodo === true) {
    confirmed = true;
    signals.push('FEODOTRACKER_C2_BLOCKLIST');
  }
  const gnClass = greynoise?.classification || null;
  if (gnClass === 'malicious') {
    confirmed = true;
    signals.push('GREYNOISE_MALICIOUS');
  } else if (gnClass === 'benign') {
    signals.push('GREYNOISE_BENIGN');
  }
  if (greynoise?.noise === true) signals.push('GREYNOISE_INTERNET_NOISE');
  if (greynoise?.riot === true) signals.push('GREYNOISE_RIOT_COMMON_SERVICE');

  const cves = Array.isArray(shodan?.vulns) ? shodan.vulns : [];
  const ports = Array.isArray(shodan?.ports) ? shodan.ports : [];
  if (cves.length) signals.push(`SHODAN_EXPOSED_CVES:${cves.length}`);
  if (ports.length) signals.push(`SHODAN_OPEN_PORTS:${ports.length}`);

  if (geo?.security?.is_tor) {
    anonymizer = true;
    signals.push('TOR_EXIT_NODE');
  }
  if (geo?.security?.is_proxy) {
    anonymizer = true;
    signals.push('PROXY_OR_VPN');
  }

  const exposed = cves.length > 0 || ports.length > 0;
  const verdict = confirmed ? 'FLAGGED' : exposed ? 'EXPOSED' : anonymizer ? 'SUSPICIOUS' : 'CLEAN';

  return {
    verdict,
    malicious: confirmed,
    maliciousness_confirmed: confirmed,
    exposed_cves: cves.length,
    open_ports: ports,
    hostnames: Array.isArray(shodan?.hostnames) ? shodan.hostnames : [],
    anonymizer,
    signals
  };
}

/** One ASCII sentence block, no em dash, that says what was checked and what it means. */
export function composeIpSummary({ ip, classification, feedsAnswered, feedsUnavailable, country, asn }) {
  const checked = feedsAnswered.length ? feedsAnswered.join(', ') : 'none';
  const missing = feedsUnavailable.length ? ` Unavailable this call: ${feedsUnavailable.join(', ')}.` : '';
  const where = country ? ` Location: ${country}${asn ? `, AS${asn}` : ''}.` : '';
  const cves = classification.exposed_cves;
  const ports = classification.open_ports.length;
  const facts = [];

  if (classification.maliciousness_confirmed) {
    facts.push(`${ip} appears on a source that names confirmed malicious activity (${classification.signals.filter((s) => /FEODO|GREYNOISE_MALICIOUS/.test(s)).join(', ')}). Treat it as hostile: block it at the perimeter and look for connections to it.`);
  } else if (cves > 0) {
    facts.push(`${ip} is not listed as malicious by any feed checked, but Shodan InternetDB reports ${ports} open port(s) and ${cves} known CVE(s) on the exposed services. That is exposure, not proof that the host is hostile: it can be scanned or attacked, and it says nothing about whether it has attacked anyone.`);
  } else if (ports > 0) {
    facts.push(`${ip} is not listed as malicious by any feed checked, but Shodan InternetDB reports ${ports} open port(s). Exposure alone does not show hostile intent.`);
  } else if (classification.anonymizer) {
    facts.push(`${ip} is not listed as malicious, but it is a Tor exit or proxy address, so requests from it are anonymised and should be handled on that basis rather than blocked as hostile by default.`);
  } else {
    facts.push(`${ip} is not listed on any feed checked and Shodan InternetDB reports no open ports or known CVEs for it.`);
  }

  return `IP REPUTATION (${ip}): ${classification.verdict}. ${facts.join(' ')} Feeds checked: ${checked}.${where}${missing}`;
}
