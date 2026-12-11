// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isForUserOnly, isYesNo, until, writeDate } from './dom';

describe('isForUserOnly', () => {
  // Word for word from public forms, with the board each is on.
  it.each([
    ['To confirm you are a human applicant, please select the THIRD option from the list below.'], // greenhouse: zonecompanysoftwareconsultingllc
    ["To verify you are a human, please select only 'blue' and 'square' from the list below."], // greenhouse: memx
    ['Human > AI - welche Zahl kommt als nächstes? 1, 2, 3, 4, 5'], // lever: skaylink
    ['I confirm, that I have read the NavVis Privacy Notice for the handling of my personal data.'], // greenhouse: navvis
    [
      'By selecting YES, I consent to receive recruiting SMS messages from Vercel at the phone number provided above.',
    ], // greenhouse: vercel
    ['I certify that my answers are true and complete to the best of my knowledge.'], // greenhouse: onestream
    ['I hereby authorize this electronic signature submittal to serve as my legal signature.'], // greenhouse: smxtech
    [
      'Do you consent to Smartly retaining your personal information after the recruitment process?',
    ], // greenhouse: smartlyio
  ])('leaves to the user: %s', (question) => {
    expect(isForUserOnly(question, true, [])).toBe(true);
  });

  it.each([
    [
      "Do you know anyone who currently works at Human Interest? If so, please provide the employee's name.",
    ], // greenhouse: humaninterest
    ['Are you willing to consent to a pre-employment background check?'], // greenhouse: hexarmor
    [
      'Are you currently subject to any non-compete or non-solicitation agreement that would impact your ability to work at Airbnb?',
    ], // greenhouse: airbnb
    ['Please confirm your Right to Work status in the location where this job is advertised.'], // greenhouse: monzo
    ['Do you have the CompTIA Security + CE certification?'], // greenhouse: datasystemsanalystsinc
    ['Are you currently authorized to work for any employer in the country you are applying to?'], // greenhouse: dropbox
  ])('is an ordinary question: %s', (question) => {
    expect(isForUserOnly(question, true, ['Yes', 'No'])).toBe(false);
  });

  it('takes a choice with one option for an agreement', () => {
    expect(isForUserOnly('Massachusetts Notification', true, ['Acknowledge/Confirm'])).toBe(true);
  });

  it('keeps a text question about privacy, but not a signature', () => {
    expect(isForUserOnly('Which privacy rules have you worked with?', false, [])).toBe(false);
    expect(
      isForUserOnly('I hereby certify that I have not withheld any information', false, []),
    ).toBe(true);
  });
});

describe('isYesNo', () => {
  it('knows yes and no in other languages, and nothing else', () => {
    expect(isYesNo(['Yes', 'No'])).toBe(true);
    expect(isYesNo(['Nein', 'Ja'])).toBe(true);
    expect(isYesNo(['Sì', 'No'])).toBe(true);
    expect(isYesNo(['Yes', 'No', 'Maybe'])).toBe(false);
    expect(isYesNo(['Yes', 'Yes'])).toBe(false);
    expect(isYesNo(['Full time', 'Part time'])).toBe(false);
  });
});

describe('writeDate', () => {
  it('writes a date the way the field asks', () => {
    expect(writeDate('2027-02-01', 'Earliest start date (DD/MM/YYYY)')).toBe('01/02/2027');
    expect(writeDate('2027-02-01', 'MM/DD/YYYY')).toBe('02/01/2027');
    expect(writeDate('2027-02-01', 'Eintrittsdatum, TT.MM. oder dd.mm.yyyy')).toBe('01.02.2027');
    expect(writeDate('2027-02-01', 'Earliest start date')).toBe('2027-02-01');
  });
});

describe('until', () => {
  it('sees a change of the page, and gives up at its limit or when told to', async () => {
    document.body.innerHTML = '<p style="display: none"></p>';
    const text = document.querySelector('p')!;
    const shown = until(() => text.style.display !== 'none' && 'shown', 5_000);
    text.style.display = 'block';
    expect(await shown).toBe('shown');
    expect(await until(() => null, 10)).toBeNull();
    const stop = new AbortController();
    const never = until(() => null, Infinity, stop.signal);
    stop.abort();
    expect(await never).toBeNull();
  });
});
