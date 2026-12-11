import { describe, expect, it } from 'vitest';
import { pickPlace } from './place';

const LONDON = { city: 'London', region: 'England', country: 'GB' };

describe('the user’s own city among a search’s suggestions', () => {
  it.each([
    [['London, ON, Canada', 'London, UK', 'London, KY, USA'], 1],
    [['London, Ontario, Canada', 'London, England, United Kingdom'], 1],
    [['Londonderry, UK', 'New London, CT, USA'], null],
    [['London'], null],
    [[], null],
  ])('%j → %s', (suggestions, at) => {
    expect(pickPlace(suggestions, 'London, United Kingdom', LONDON)).toBe(at);
  });

  it('accents do not matter, and the region decides between two of one name', () => {
    const place = { city: 'São Paulo', region: 'São Paulo', country: 'Brazil' };
    expect(pickPlace(['Sao Paulo, Brazil'], '', place)).toBe(0);
    const springfield = { city: 'Springfield', region: 'Illinois', country: 'US' };
    const found = ['Springfield, Missouri, USA', 'Springfield, Illinois, USA'];
    expect(pickPlace(found, '', springfield)).toBe(1);
  });

  it('without a place only the very same words count', () => {
    expect(pickPlace(['London, UK', 'Leeds, UK'], 'leeds uk', undefined)).toBe(1);
    expect(pickPlace(['London, UK'], 'London', undefined)).toBeNull();
  });
});
