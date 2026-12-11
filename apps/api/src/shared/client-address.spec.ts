import { describe, expect, it } from 'vitest';
import { addressToCount } from './client-address.js';

describe('the address a per-IP limit counts by', () => {
  it('an IPv4 address is counted as itself, also when it arrives written as IPv6', () => {
    expect(addressToCount('203.0.113.7')).toBe('203.0.113.7');
    expect(addressToCount('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(addressToCount('::ffff:cb00:7107')).toBe('203.0.113.7');
  });

  it('an IPv6 address is counted by its /64, the block one connection gets, so changing the rest is no new client', () => {
    const block = addressToCount('2001:db8:1:2::1');
    expect(block).toBe('2001:db8:1:2::/64');
    for (const same of ['2001:db8:1:2::ffff', '2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd'])
      expect(addressToCount(same)).toBe(block);
    expect(addressToCount('2001:db8:1:3::1')).not.toBe(block);
    expect(addressToCount('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressToCount('::1')).toBe('0:0:0:0::/64');
  });

  it('anything else is counted as it came', () => {
    for (const text of ['unknown', 'fe80::1%en0', '']) expect(addressToCount(text)).toBe(text);
  });
});
