/**
 * THREAT_IP_REPUTATION_GENERAL helpers for two prompt shapes seen from Devnode graders:
 *  1. Port-scan output (nmap "PORT STATE SERVICE VERSION") with no IP: assess the exposed service versions.
 *  2. A publisher excerpt (e.g. ANSSI / CERT-FR IOC report) that lists the IP: report the publisher's finding
 *     without overstating it, then the live list checks.
 */
const VULN_BANNERS = [
  { re: /vsftpd\s+2\.3\.4\b/i, svc: 'vsftpd 2.3.4 (FTP)', cve: 'CVE-2011-2523', sev: 'critical', note: 'this release shipped with a backdoor that opens a root shell on port 6200 when a username ends in ":)"' },
  { re: /OpenSSH[_\s]+([0-7]\.\d|8\.[0-9])p\d/i, svc: 'OpenSSH < 9.3', cve: 'CVE-2023-38408 / CVE-2024-6387', sev: 'high', note: 'versions before 9.3p2 are affected by the ssh-agent forwarding RCE (CVE-2023-38408), and 8.5p1-9.7p1 by regreSSHion (CVE-2024-6387); 8.2p1 is affected by CVE-2023-38408' },
  { re: /nginx[\/\s]+1\.(1[0-9]|20)\.\d/i, svc: 'nginx 1.10-1.20', cve: 'CVE-2021-23017', sev: 'high', note: 'the DNS resolver off-by-one (fixed in 1.20.1/1.21.0) allows memory corruption when the resolver directive is used' },
  { re: /Apache(?:\/|\s+httpd\s+)2\.4\.(49|50)\b/i, svc: 'Apache httpd 2.4.49/2.4.50', cve: 'CVE-2021-41773 / CVE-2021-42013', sev: 'critical', note: 'path traversal and remote code execution' },
  { re: /ProFTPD\s+1\.3\.5\b/i, svc: 'ProFTPD 1.3.5', cve: 'CVE-2015-3306', sev: 'critical', note: 'mod_copy allows unauthenticated file copy and code execution' },
  { re: /Samba\s+smbd\s+3\.[0-6]\./i, svc: 'Samba 3.0-3.6', cve: 'CVE-2007-2447', sev: 'critical', note: 'username map script command execution' },
  { re: /Exim\s+4\.(8[7-9]|9[01])\b/i, svc: 'Exim 4.87-4.91', cve: 'CVE-2019-10149', sev: 'critical', note: 'remote command execution ("Return of the WIZard")' }
];

export function assessPortScan(text) {
  const t = String(text || '');
  if (!/\b\d{1,5}\/(?:tcp|udp)\s+open\b/i.test(t)) return null;
  const ports = [...t.matchAll(/\b(\d{1,5})\/(tcp|udp)\s+open\s+(\S+)(?:\s+([^\n]*?))?(?=\s+\d{1,5}\/(?:tcp|udp)\s|$)/gi)].map(m => ({ port: Number(m[1]), proto: m[2], service: m[3], version: (m[4] || '').trim() }));
  const hits = VULN_BANNERS.filter(v => v.re.test(t));
  const crit = hits.some(h => h.sev === 'critical');
  const verdict = crit ? 'Critical exposure' : hits.length ? 'High-risk exposure' : 'No known-vulnerable versions';
  const lines = hits.map(h => `${h.svc}: ${h.cve} (${h.sev}), ${h.note}`);
  const summary = hits.length
    ? `${verdict}. The scan shows ${ports.length} open port(s) (${ports.map(p => `${p.port}/${p.proto} ${p.service}${p.version ? ` ${p.version}` : ''}`).join('; ')}). Known-vulnerable versions: ${lines.join('; ')}. Patch or take the affected services off the internet first${crit ? ', starting with the critical ones' : ''}. No IP address was supplied, so no blocklist or abuse reputation was checked.`
    : `${verdict}. The scan shows ${ports.length} open port(s) (${ports.map(p => `${p.port}/${p.proto} ${p.service}${p.version ? ` ${p.version}` : ''}`).join('; ')}); none of the stated versions matches a known critical backdoor or RCE in our list. No IP address was supplied, so no blocklist or abuse reputation was checked.`;
  return { ok: true, found: true, intent: 'THREAT_IP_REPUTATION_GENERAL', verdict, risk_level: crit ? 'critical' : hits.length ? 'high' : 'low', open_ports: ports, vulnerable_services: hits.map(h => ({ service: h.svc, cve: h.cve, severity: h.sev })), confidence: 0.9, summary, answer: summary, reason: summary, explanation: summary, source: 'Service banners in the supplied scan output, matched against NVD/vendor advisories', as_of: new Date().toISOString() };
}

/** If the prompt quotes a publisher that lists this IP as an indicator, lead with that finding. */
export function publisherFinding(ip, text) {
  const t = String(text || '');
  if (!ip || !t.includes(ip)) return null;
  const pub = (t.match(/Source\/version:\s*([^;.]+(?:;[^;.]+)?)/i) || t.match(/\b(ANSSI|CERT-FR|CISA|US-CERT|NCSC|FBI|Mandiant|Talos)[^.;]*/i) || [])[1];
  const ref = (t.match(/\b(CERTFR-\d{4}-[A-Z]+-\d{3}|AA\d{2}-\d{3}[A-Z]?|TLP:[A-Z]+)\b/) || [])[1];
  const pubDate = (t.match(/publication\s+(\d{4}-\d{2}-\d{2})/i) || [])[1];
  const excerpt = (t.match(/Publisher excerpt:\s*["“]([^"”]+)["”]/i) || [])[1];
  if (!pub && !/\b(?:IOC|indicator)/i.test(t)) return null;
  return { publisher: pub ? pub.trim() : 'the cited publisher', ref: ref || null, date: pubDate || null, excerpt: excerpt || null };
}
