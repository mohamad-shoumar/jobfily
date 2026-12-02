import { describe, expect, it } from 'vitest';
import { companyKey } from './company.js';

// Company names quoted from Greenhouse's company_name field in the 2026-11-28 fetch.

describe('companyKey', () => {
  it('drops a trailing legal form', () => {
    expect(companyKey('Gotion, Inc.')).toBe('gotion');
    expect(companyKey('The Quality Group GmbH')).toBe(companyKey('The Quality Group '));
    expect(companyKey('Acurus Solutions Private Limited')).toBe('acurus solutions');
    expect(companyKey('Connor, Clark & Lunn Financial Group Ltd.')).toBe(
      'connor clark and lunn financial group',
    );
    expect(companyKey('Zone & Co')).toBe('zone');
    expect(companyKey('Soho House & Co.')).toBe('soho house');
    expect(companyKey('Seso Inc.,')).toBe('seso');
    expect(companyKey('Angitia Incorporated Limited')).toBe('angitia');
    expect(companyKey('Avegant Corp.')).toBe('avegant');
    expect(companyKey('Fidelity & Guaranty Life Insurance Company')).toBe(
      'fidelity and guaranty life insurance',
    );
  });

  it('keeps words that tell two companies apart', () => {
    expect(companyKey('Online Birds Austria GmbH')).not.toBe(companyKey('Online Birds GmbH'));
    expect(companyKey('Connor, Clark & Lunn Private Capital Ltd. ')).toBe(
      'connor clark and lunn private capital',
    );
  });

  it('drops a web domain ending', () => {
    expect(companyKey('Apollo.io')).toBe('apollo');
    expect(companyKey('Otter.ai')).toBe('otter');
    expect(companyKey('Study.com')).toBe('study');
    expect(companyKey('Solo.io, Inc.')).toBe('solo');
  });

  it('drops a bracketed note', () => {
    expect(companyKey('Exadel Inc (Website)')).toBe('exadel');
    expect(companyKey('PhyNet Dermatology LLC (External)')).toBe('phynet dermatology');
  });

  it('drops a leading "The"', () => {
    expect(companyKey('The Trade Desk')).toBe('trade desk');
    expect(companyKey('THE ICONIC')).toBe('iconic');
  });

  it('reads & as "and", ignoring case and accents', () => {
    expect(companyKey('Qube Research & Technologies')).toBe('qube research and technologies');
    expect(companyKey('Clēnera, LLC')).toBe('clenera');
  });
});
