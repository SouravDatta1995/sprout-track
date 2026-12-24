import net from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export type NtfyValidationResult<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
]);

function isPrivateIpv4Octets(a: number, b: number, c: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  return isPrivateIpv4Octets(nums[0], nums[1], nums[2]);
}

function expandIpv6ToHextets(rawIp: string): number[] | null {
  const withoutZone = rawIp.split('%')[0].toLowerCase();
  const parts = withoutZone.split('::');
  if (parts.length > 2) return null;

  const parseSegmentGroup = (group: string): number[] | null => {
    if (!group) return [];
    const tokens = group.split(':');
    const result: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes('.')) {
        // Embedded IPv4 only valid at the end
        if (i !== tokens.length - 1) return null;
        const octets = token.split('.').map((o) => Number(o));
        if (
          octets.length !== 4 ||
          octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)
        ) {
          return null;
        }
        result.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        result.push(parseInt(token, 16));
      }
    }
    return result;
  };

  if (parts.length === 1) {
    const hextets = parseSegmentGroup(parts[0]);
    return hextets && hextets.length === 8 ? hextets : null;
  }

  const head = parseSegmentGroup(parts[0]);
  const tail = parseSegmentGroup(parts[1]);
  if (!head || !tail) return null;
  const missing = 8 - (head.length + tail.length);
  if (missing < 1) return null;

  return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

function isPrivateIpv6(ip: string): boolean {
  const h = expandIpv6ToHextets(ip);
  if (!h) return true; // Fail closed on unparseable IPv6

  // Unspecified ::
  if (h.every((v) => v === 0)) return true;

  // Loopback ::1
  if (h.slice(0, 7).every((v) => v === 0) && h[7] === 1) return true;

  // IPv4-mapped (::ffff:0:0/96) or IPv4-compatible (::/96)
  const isV4Mapped = h.slice(0, 5).every((v) => v === 0) && h[5] === 0xffff;
  const isV4Compat = h.slice(0, 6).every((v) => v === 0);
  if (isV4Mapped || isV4Compat) {
    const a = (h[6] >> 8) & 0xff;
    const b = h[6] & 0xff;
    const c = (h[7] >> 8) & 0xff;
    return isPrivateIpv4Octets(a, b, c);
  }

  // Unique local addresses fc00::/7
  if ((h[0] & 0xfe00) === 0xfc00) return true;

  // Link-local fe80::/10
  if ((h[0] & 0xffc0) === 0xfe80) return true;

  // Multicast ff00::/8
  if ((h[0] & 0xff00) === 0xff00) return true;

  return false;
}

function isPrivateOrReservedHostname(rawHostname: string): boolean {
  const unwrapped =
    rawHostname.startsWith('[') && rawHostname.endsWith(']')
      ? rawHostname.slice(1, -1)
      : rawHostname;
  const cleanHost = unwrapped.replace(/\.+$/, '').toLowerCase();

  if (!cleanHost) return true;
  if (BLOCKED_HOSTNAMES.has(cleanHost)) return true;
  if (
    cleanHost.endsWith('.localhost') ||
    cleanHost.endsWith('.local') ||
    cleanHost.endsWith('.internal')
  ) {
    return true;
  }

  if (net.isIPv4(cleanHost)) {
    return isPrivateIpv4(cleanHost);
  }

  if (net.isIPv6(cleanHost)) {
    return isPrivateIpv6(cleanHost);
  }

  return false;
}

/**
 * Validates a user-supplied ntfy server URL against SSRF and scheme rules.
 * Strips trailing slashes on valid URLs.
 */
export function validateNtfyServerUrl(
  rawUrl: string,
  allowPrivate: boolean = process.env.NTFY_ALLOW_PRIVATE_URLS === 'true',
): NtfyValidationResult<{ url: string }> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'Server URL is required' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid server URL' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Server URL must use https:// or http://' };
  }

  if (!allowPrivate && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Server URL must use https:// unless private URLs are explicitly allowed',
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Server URL must not include embedded credentials' };
  }

  if (parsed.search || parsed.hash) {
    return { ok: false, error: 'Server URL must not include query parameters or fragments' };
  }

  if (!allowPrivate && isPrivateOrReservedHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'Private, loopback, and link-local server URLs are not allowed',
    };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return {
    ok: true,
    url: `${parsed.origin}${normalizedPath}`,
  };
}

/**
 * Resolves a hostname via DNS and ensures every returned IP is public
 * (failing closed on lookup errors, empty results, or private/loopback/link-local IPs).
 */
export async function assertPublicHostDns(
  hostname: string,
  lookupFn: DnsLookupFn = dnsLookup,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const unwrapped =
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;
  const cleanHost = unwrapped.replace(/\.+$/, '').toLowerCase();

  if (!cleanHost) {
    return { ok: false, error: 'Hostname is required' };
  }

  if (net.isIP(cleanHost)) {
    const blocked = net.isIPv4(cleanHost)
      ? isPrivateIpv4(cleanHost)
      : isPrivateIpv6(cleanHost);
    return blocked
      ? { ok: false, error: 'Private, loopback, and link-local addresses are not allowed' }
      : { ok: true };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(cleanHost, { all: true });
  } catch {
    return { ok: false, error: `Failed to resolve hostname: ${cleanHost}` };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, error: `Hostname resolved to no addresses: ${cleanHost}` };
  }

  for (const record of records) {
    const addr = record.address;
    if (net.isIPv4(addr) && isPrivateIpv4(addr)) {
      return {
        ok: false,
        error: 'Hostname resolves to a private, loopback, or link-local IPv4 address',
      };
    }
    if (net.isIPv6(addr) && isPrivateIpv6(addr)) {
      return {
        ok: false,
        error: 'Hostname resolves to a private, loopback, or link-local IPv6 address',
      };
    }
    if (!net.isIP(addr)) {
      return { ok: false, error: 'Hostname resolved to an invalid IP address' };
    }
  }

  return { ok: true };
}

/**
 * Returns true only when `url` is a publicly reachable HTTPS URL
 * (never localhost, LAN, link-local, or plain HTTP), independent of
 * NTFY_ALLOW_PRIVATE_URLS. Used to decide if external ntfy servers can fetch
 * attached progress card images.
 */
export function isPublicReachableUrl(url: string): boolean {
  if (typeof url !== 'string' || !url.trim()) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }

  if (parsed.username || parsed.password) {
    return false;
  }

  return !isPrivateOrReservedHostname(parsed.hostname);
}

/**
 * Validates an ntfy topic name (non-empty, no whitespace, slashes, or URL delimiters).
 */
export function validateNtfyTopic(
  topic: string,
): NtfyValidationResult<{ topic: string }> {
  if (typeof topic !== 'string') {
    return { ok: false, error: 'Topic is required' };
  }

  const trimmed = topic.trim();
  if (!trimmed) {
    return { ok: false, error: 'Topic cannot be empty' };
  }

  if (trimmed.length > 128) {
    return { ok: false, error: 'Topic must be 128 characters or fewer' };
  }

  if (trimmed === '.' || trimmed === '..') {
    return { ok: false, error: 'Invalid topic name' };
  }

  if (/[\s/\\?#&\x00-\x1f\x7f]/.test(trimmed)) {
    return {
      ok: false,
      error: 'Topic cannot contain spaces, slashes, or URL control characters',
    };
  }

  return { ok: true, topic: trimmed };
}
