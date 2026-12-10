/**
 * What a per-IP limit counts by: an IPv4 address itself; an IPv6 address's /64, because one home or
 * server gets that whole block and could otherwise take a new address for every request. An IPv4
 * address written as IPv6 (::ffff:a.b.c.d) is the IPv4 one. Text that is no address is kept as it is.
 */
export function addressToCount(ip: string): string {
  // A bracketed host the URL parser takes is an IPv6 address; one with a zone (%en0) is not taken.
  if (!ip.includes(':') || !URL.canParse(`http://[${ip}]/`)) return ip;
  // The URL parser writes every form of an address one way: "2001:db8:1:2::1", lower case.
  const [head = '', tail] = new URL(`http://[${ip}]/`).hostname.slice(1, -1).split('::');
  const start = head === '' ? [] : head.split(':');
  const end = tail ? tail.split(':') : [];
  const groups = [...start, ...Array<string>(8 - start.length - end.length).fill('0'), ...end];
  if (groups.slice(0, 5).every((g) => g === '0') && groups[5] === 'ffff')
    return groups
      .slice(6)
      .map((g) => parseInt(g, 16))
      .map((n) => `${n >> 8}.${n & 255}`)
      .join('.');
  return `${groups.slice(0, 4).join(':')}::/64`;
}
