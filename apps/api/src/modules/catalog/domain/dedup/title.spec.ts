import { describe, expect, it } from 'vitest';
import { titleKey } from './title.js';

// Titles and locations quoted from real postings in the 2026-11-28 fetch; the board is named.

describe('titleKey', () => {
  it('drops gender tags in every form the boards use', () => {
    expect(titleKey('Java Full Stack Developer (f/m/d)', 'Wien')).toBe(
      titleKey('Java Full Stack Developer', 'Wien'),
    ); // qualysoft
    expect(titleKey('Front Office Coordinator / Guest Service Agent (m/w/d)', 'Munich')).toBe(
      'front office coordinator guest service agent',
    ); // helsing
    expect(titleKey('Lead, Photography (x/f/m)', 'Berlin, Berlin, Germany')).toBe(
      'lead photography',
    ); // hellofresh
    expect(titleKey('(Senior) Tax Manager (d/w/m)', 'Berlin, München')).toBe('senior tax manager'); // scout24
    expect(titleKey('Data Engineer H/F', 'France - Paris')).toBe('data engineer'); // capco
    expect(titleKey('AI Workflow Specialist (All Genders) ', 'Berlin, Berlin, Germany')).toBe(
      'ai workflow specialist',
    ); // hellofresh
    expect(titleKey('AI Platform Lead (gn)', 'Deutschland, remote')).toBe('ai platform lead'); // thequalitygroupgmbh2
    expect(titleKey('Application Manager (Mensch)', 'Dusseldorf, Germany')).toBe(
      'application manager',
    ); // wppmedia
  });

  it('keeps level words: Senior and plain are different openings', () => {
    expect(titleKey('Senior Network Engineer', 'Hybrid')).not.toBe(
      titleKey('Network Engineer', 'Hybrid'),
    ); // cloudflare
    expect(titleKey('Business Analyst (Senior)', 'São Paulo, São Paulo, Brazil')).toBe(
      'business analyst senior',
    ); // sumup
    expect(titleKey('Senior Software Engineer I', 'Toronto')).not.toBe(
      titleKey('Senior Software Engineer II', 'Toronto'),
    ); // braze
  });

  it('spells Sr. and Jr out, so Sr. Network Engineer is Senior Network Engineer', () => {
    expect(titleKey('Sr. Technical Program Manager', 'Hybrid')).toBe(
      'senior technical program manager',
    ); // cloudflare
    expect(titleKey('Jr. Account Executive', 'US Remote')).toBe('junior account executive'); // yipitdatajobs
    expect(titleKey('Jr Level Software Developer', null)).toBe('junior level software developer'); // eleviassociates
  });

  it('drops requisition ids', () => {
    expect(titleKey('AI Engineer (R-20123)', null)).toBe('ai engineer'); // dnb
    expect(titleKey('Account Director, Public Sector - m/f/d (R-20125)', null)).toBe(
      'account director public sector',
    ); // dnb
    expect(titleKey('R0000860 - Professional Services Consultant', null)).toBe(
      'professional services consultant',
    ); // newrelic
    expect(
      titleKey('Bilingual English and Spanish Member Loyalty Representative (R14253)', null),
    ).toBe('bilingual english and spanish member loyalty representative'); // oportun
    expect(titleKey('Case Manager - Fontaine Inn (JR 5906)', null)).toBe(
      'case manager fontaine inn',
    ); // epath
    expect(titleKey('[Job-31573] AI Engineer Master', null)).toBe('ai engineer master'); // ciandt
    expect(
      titleKey('[Job- 32405] Senior Back End Developer  (Python/Golang & SAP), Brazil', 'Brazil'),
    ).toBe('senior backend developer python golang and sap brazil'); // ciandt
    expect(titleKey('CANES SME Course Developer  (Job 1488 )', null)).toBe(
      'canes sme course developer',
    ); // dlhcorporation
    expect(
      titleKey(
        'Consulting Associate (Antitrust & Competition Economics practice) - Job ID 21761.67.14 ',
        null,
      ),
    ).toBe('consulting associate antitrust and competition economics practice'); // charlesriverassociates
  });

  it('keeps numbers that are not ids: years, form names, short codes', () => {
    expect(titleKey('Sales Engineering Intern (London), Summer 2027', 'London, England, UK')).toBe(
      'sales engineering intern summer 2027',
    ); // rubrik
    expect(titleKey('Radiologist - 1099 (Remote)', 'Remote')).toBe('radiologist 1099'); // prenuvo
    expect(titleKey('(1643) Senior Backend Modernization Engineer (.NET)', 'Latin America')).toBe(
      '1643 senior backend modernization engineer dotnet',
    ); // nortal
    expect(titleKey('SAC Developer (5548)', 'United States')).toBe('sac developer 5548'); // smxtech
  });

  it('drops a bracketed place only when the posting is located there', () => {
    expect(titleKey('Backend Engineer (Berlin)', 'Berlin')).toBe('backend engineer'); // traderepublicbank
    expect(titleKey('Manager, Fulfillment and Distribution (UK)', 'Remote - UK')).toBe(
      'manager fulfillment and distribution',
    ); // ag1
    expect(titleKey('Staff Software Engineer - Reference Data - AI/ML (UK)', 'Edinburgh, UK')).toBe(
      'staff software engineer reference data ai ml',
    ); // addepar1
    expect(titleKey('C++ Software Engineer (DV Commodities - London)', 'London')).toBe(
      'cpp software engineer dv commodities london',
    ); // dvtrading: not only a place, so it stays
    expect(
      titleKey('Director of Human Capital Management (EMEA)', 'London, England, United Kingdom'),
    ).toBe('director of human capital management emea'); // schonfeld: EMEA is not where it is listed
    expect(
      titleKey(
        'Senior Finance Consultant: Corporate Strategy & Research - Remote Advisory (Berlin)',
        'Remote',
      ),
    ).toBe('senior finance consultant corporate strategy and research advisory berlin'); // prolificacademicltd
  });

  it('keeps a bracket that names no place: "(Field)" and "(Global)" are part of the job', () => {
    expect(titleKey('Medical Assistant (Field)', 'San Jose, CA')).toBe('medical assistant field'); // accesshealthca
    expect(
      titleKey('GSI Specialty Seller, Identity Resilience (Global)', 'Remote - United States'),
    ).toBe('gsi specialty seller identity resilience global'); // rubrik
  });

  it('keeps a place written into the title without brackets', () => {
    // ciandt posts one title per country.
    expect(titleKey('[Job-31837] Master DataOps, Brazil', 'Brazil')).not.toBe(
      titleKey('[Job-31837] Master DataOps, Colombia', 'Brazil'),
    );
  });

  it('drops work-mode words', () => {
    expect(titleKey('Shop and Station Agent (On-site) ', 'Edinburgh')).toBe(
      'shop and station agent',
    ); // flix
    expect(titleKey('2027 Spring Communications Intern (Onsite)', 'Little Rock, Arkansas')).toBe(
      '2027 spring communications intern',
    ); // clintonfoundation
    expect(titleKey('Front End Engineer (Hybrid)', 'Chicago, IL ')).toBe('frontend engineer'); // rewardsnetwork
    expect(
      titleKey(
        'Hartford Healthcare HHC 24/7-Advanced Practice Provider (APP), CT-100% Remote',
        'Remote',
      ),
    ).toBe('hartford healthcare hhc 24 7 advanced practice provider app ct'); // khealthcareers
    expect(
      titleKey('AI Trainer - Advanced Japanese Fluency (Fully Remote- Canada)', 'Remote'),
    ).toBe('ai trainer advanced japanese fluency canada'); // prolificacademicltd
  });

  it('keeps C++, C# and .NET apart', () => {
    expect(titleKey('C++ Developer', null)).toBe('cpp developer');
    expect(titleKey('C# Developer', 'San Jose, CA, USA')).toBe('csharp developer'); // veeamsoftware
    expect(titleKey('.NET Developer', 'Spain ')).toBe('dotnet developer'); // wizeline
    expect(titleKey('Senior Software Engineer (.NET/C#)', 'Dublin, Ireland')).toBe(
      'senior software engineer dotnet csharp',
    ); // ripple
  });

  it('reads Back-End, Front End and Full-Stack as one word each', () => {
    expect(titleKey('Back-End Developer', 'Belgium (Remote)')).toBe('backend developer'); // sunriseunitedstatesinc
    expect(titleKey('Back End Developer - SFCC', 'United States')).toBe('backend developer sfcc'); // fsastorecom
    expect(titleKey('Senior Front-End Engineer', 'San Francisco, CA')).toBe(
      titleKey('Senior Frontend Engineer', 'San Francisco, CA'),
    ); // mochihealth
    expect(titleKey('Full-Stack Engineer', 'Remote')).toBe('fullstack engineer'); // splitero
    expect(titleKey('Full Stack Engineer', null)).toBe(titleKey('Fullstack Engineer', null));
  });

  it('keeps titles written in other scripts: they are not empty', () => {
    expect(titleKey('Аналітик даних', 'Kyiv, Ukraine')).not.toBe(
      titleKey('Асистент/-ка з підтримки діяльності директорів', 'Kyiv, Ukraine'),
    ); // kyivstar
    expect(titleKey('セールスエンジニア', 'Hybrid')).not.toBe(
      titleKey('セキュリティエンジニア', 'Hybrid'),
    ); // paypay
    expect(titleKey('[쿠팡] 이츠 영업 팀장 ', 'Seoul, South Korea')).toBe('쿠팡 이츠 영업 팀장'); // coupang
    expect(titleKey('シニアプロダクトマネージャー', 'Hybrid')).toBe('シニアプロダクトマネージャー'); // paypay: kana marks kept
  });

  it('ignores case, accents and punctuation', () => {
    expect(
      titleKey('Développeur(euse) frontend senior\u00a0 - Senior Frontend Developer', null),
    ).toBe('developpeur euse frontend senior senior frontend developer'); // onespan
    expect(titleKey(' Desarrollador Backend Java Mid', 'Peru')).toBe(
      'desarrollador backend java mid',
    ); // encora10
    expect(titleKey('Sales Manager_Arlington, TX', 'Arlington, Texas, United States')).toBe(
      'sales manager arlington tx',
    ); // chowbus
  });
});
