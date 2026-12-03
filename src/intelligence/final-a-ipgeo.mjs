// Deterministic answers for special-purpose IP ranges (not publicly routable) and
// plain-English wording for IP geolocation results.

const V4_RANGES = [
  ['0.0.0.0', 8, 'the "this network" block (0.0.0.0/8)', 'RFC 1122', 'used only as a source address on the local network before an address is assigned'],
  ['10.0.0.0', 8, 'private address space (10.0.0.0/8)', 'RFC 1918', 'used inside private networks such as offices, homes and cloud VPCs'],
  ['100.64.0.0', 10, 'the shared address space (100.64.0.0/10)', 'RFC 6598', 'used by carriers between subscribers and a carrier-grade NAT (CGNAT)'],
  ['127.0.0.0', 8, 'the loopback block (127.0.0.0/8)', 'RFC 1122', 'always refers to the local host itself'],
  ['169.254.0.0', 16, 'the link-local block (169.254.0.0/16)', 'RFC 3927', 'auto-assigned on a local link when no DHCP server answers'],
  ['172.16.0.0', 12, 'private address space (172.16.0.0/12)', 'RFC 1918', 'used inside private networks'],
  ['192.0.0.0', 24, 'the IETF protocol assignments block (192.0.0.0/24)', 'RFC 6890', 'reserved for protocol use'],
  ['192.0.2.0', 24, 'TEST-NET-1 (192.0.2.0/24)', 'RFC 5737', 'set aside for documentation and examples, so no real host holds it'],
  ['192.88.99.0', 24, 'the deprecated 6to4 relay anycast block (192.88.99.0/24)', 'RFC 7526', 'no longer in public use'],
  ['192.168.0.0', 16, 'private address space (192.168.0.0/16)', 'RFC 1918', 'used inside private networks such as home and office LANs'],
  ['198.18.0.0', 15, 'the benchmarking block (198.18.0.0/15)', 'RFC 2544', 'reserved for network device benchmark testing'],
  ['198.51.100.0', 24, 'TEST-NET-2 (198.51.100.0/24)', 'RFC 5737', 'set aside for documentation and examples, so no real host holds it'],
  ['203.0.113.0', 24, 'TEST-NET-3 (203.0.113.0/24)', 'RFC 5737', 'set aside for documentation and examples, so no real host holds it'],
  ['224.0.0.0', 4, 'the multicast block (224.0.0.0/4)', 'RFC 5771', 'used for one-to-many group traffic, not for a single host'],
  ['240.0.0.0', 4, 'the reserved block (240.0.0.0/4)', 'RFC 1112', 'reserved for future use'],
  ['255.255.255.255', 32, 'the limited broadcast address', 'RFC 919', 'reaches every host on the local link only']
];

const v4ToInt = (ip) => ip.split('.').reduce((a, o) => ((a << 8) >>> 0) + Number(o), 0) >>> 0;
const maskOf = (bits) => (bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0);

function classifyV4(ip) {
  const n = v4ToInt(ip);
  for (const [base, bits, name, rfc, use] of V4_RANGES) {
    if (((n & maskOf(bits)) >>> 0) === v4ToInt(base)) return { name, rfc, use };
  }
  return null;
}

function classifyV6(ip) {
  const s = ip.toLowerCase();
  if (s === '::1') return { name: 'the IPv6 loopback address (::1)', rfc: 'RFC 4291', use: 'always refers to the local host itself' };
  if (s === '::') return { name: 'the IPv6 unspecified address (::)', rfc: 'RFC 4291', use: 'means "no address"' };
  if (/^f[cd][0-9a-f]{0,2}:/.test(s)) return { name: 'IPv6 unique local address space (fc00::/7)', rfc: 'RFC 4193', use: 'used inside private networks' };
  if (/^fe[89ab][0-9a-f]?:/.test(s)) return { name: 'IPv6 link-local address space (fe80::/10)', rfc: 'RFC 4291', use: 'valid only on a single local link' };
  if (/^ff[0-9a-f]{0,2}:/.test(s)) return { name: 'IPv6 multicast address space (ff00::/8)', rfc: 'RFC 4291', use: 'used for one-to-many group traffic' };
  if (/^2001:0?db8:/.test(s)) return { name: 'the IPv6 documentation prefix (2001:db8::/32)', rfc: 'RFC 3849', use: 'set aside for documentation and examples, so no real host holds it' };
  return null;
}

/** Extract the IP (or network address of a CIDR) from params. */
export function extractIp(params = {}) {
  const raw = String(params.ip || params.address || params.query || params.question || params.prompt || '');
  const v4 = raw.match(/\b((?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?:\.(?:25[0-5]|2[0-4]\d|[01]?\d\d?)){3})(?:\/(\d{1,2}))?/);
  if (v4) {
    const bits = v4[2] !== undefined ? Math.min(32, Number(v4[2])) : null;
    const ip = bits !== null ? [24, 16, 8, 0].map(sh => (((v4ToInt(v4[1]) & maskOf(bits)) >>> 0) >>> sh) & 255).join('.') : v4[1];
    return { ip, cidr: bits !== null ? `${ip}/${bits}` : null, family: 4 };
  }
  const v6 = raw.match(/(?:^|[\s(`'"=])((?:[0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4})(?:\/(\d{1,3}))?/);
  if (v6 && v6[1].includes(':')) return { ip: v6[1], cidr: v6[2] ? `${v6[1]}/${v6[2]}` : null, family: 6 };
  return null;
}

const ACCURACY_RE = /\baccura|\bprecis|\bcgnat\b|\bcarrier\b|\bcellular\b|\bmobile\b|\bgateway\b|\bphysically\b|\bkm\s+away\b/i;

function accuracyNote(question) {
  if (!ACCURACY_RE.test(question)) return '';
  return ' On accuracy: mobile and CGNAT traffic reaches the internet through the carrier\'s gateway, so IP geolocation databases place it where that gateway or the carrier\'s address block is registered (for example a Frankfurt gateway), not where the phone is. A user 300 km away in Munich would still appear in Frankfurt; expect city-level error of tens to hundreds of kilometres and treat country-level as the reliable resolution. Use device GPS or other signals when the user\'s physical location matters.';
}

/** Returns a full payload for special-purpose addresses, or null for public IPs. */
export function answerSpecialIp(params = {}) {
  const hit = extractIp(params);
  if (!hit) return null;
  const cls = hit.family === 4 ? classifyV4(hit.ip) : classifyV6(hit.ip);
  if (!cls) return null;
  const question = String(params.question || params.query || params.prompt || '');
  const subject = hit.cidr ? `${hit.cidr} (network address ${hit.ip})` : hit.ip;
  const summary = `${subject} is part of ${cls.name}, which ${cls.rfc} reserves; it is ${cls.use}. It is not publicly routable on the internet, so it has no geographic location, no country, no assigned ISP and no autonomous system number, and no organisation's public traffic can be traced to it.${accuracyNote(question)}`;
  return {
    ok: true,
    intent: 'IP_GEOLOCATION_GENERAL',
    ip: hit.ip,
    cidr: hit.cidr,
    routable: false,
    special_purpose: cls.name,
    rfc: cls.rfc,
    country: null,
    city: null,
    latitude: null,
    longitude: null,
    isp: null,
    asn: null,
    verdict: 'Not routable',
    confidence: 0.99,
    source: 'IANA IPv4/IPv6 Special-Purpose Address Registry',
    summary,
    explanation: summary,
    answer: summary,
    reason: summary,
    results: [summary],
    as_of: new Date().toISOString()
  };
}

/** Rephrase a public-IP geolocation result to answer the question directly. */
export function polishGeoResult(out, params = {}) {
  if (!out || !out.ok || !out.country) return out;
  const question = String(params.question || params.query || params.prompt || '');
  const lat = Number(out.latitude); const lon = Number(out.longitude);
  const place = `${out.city ? `${out.city}, ` : ''}${out.country}`;
  const net = [out.isp ? `ISP ${out.isp}` : '', out.asn || ''].filter(Boolean).join(', ');
  const summary = `${out.ip} is located in ${place} (approximate coordinates ${lat.toFixed(4)}, ${lon.toFixed(4)})${net ? `; ${net}` : ''}. Source: ${out.source || 'IP geolocation database'}, looked up ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. IP geolocation is approximate and reflects where the address block is registered or routed.${accuracyNote(question)}`;
  return { ...out, verdict: place, summary, explanation: summary, answer: summary, reason: summary, results: [summary] };
}
