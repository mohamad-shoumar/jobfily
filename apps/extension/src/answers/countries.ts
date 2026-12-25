import { plainWords } from '@jobfily/shared';

/**
 * Countries as forms write them. The names come from the browser (Intl.DisplayNames, in the languages
 * of most forms); here are the nationalities, and the names forms use that the browser does not.
 */

/** Every country and territory with its nationality; "/" separates spellings. */
const NATIONALITIES = `
AD Andorran|AE Emirati/Emirian|AF Afghan|AG Antiguan or Barbudan/Antiguan|AI Anguillan|AL Albanian
AM Armenian|AO Angolan|AQ Antarctic|AR Argentine/Argentinian/Argentinean|AS American Samoan|AT Austrian
AU Australian|AW Aruban|AX Åland Islander|AZ Azerbaijani/Azeri|BA Bosnian/Bosnian or Herzegovinian
BB Barbadian|BD Bangladeshi|BE Belgian|BF Burkinabé/Burkinabe|BG Bulgarian|BH Bahraini|BI Burundian
BJ Beninese/Beninois|BL Barthélemois|BM Bermudian/Bermudan|BN Bruneian|BO Bolivian|BQ Bonaire
BR Brazilian|BS Bahamian|BT Bhutanese|BW Botswanan/Motswana|BY Belarusian|BZ Belizean|CA Canadian
CC Cocos Islander|CD Congolese (DRC)|CF Central African|CG Congolese (Republic)|CH Swiss|CI Ivorian
CK Cook Islander|CL Chilean|CM Cameroonian|CN Chinese|CO Colombian|CR Costa Rican|CU Cuban
CV Cape Verdean/Cabo Verdean|CW Curaçaoan|CX Christmas Islander|CY Cypriot|CZ Czech|DE German
DJ Djiboutian|DK Danish|DM Dominican (Dominica)|DO Dominican (Dominican Republic)|DZ Algerian
EC Ecuadorian|EE Estonian|EG Egyptian|EH Sahrawi|ER Eritrean|ES Spanish|ET Ethiopian|FI Finnish
FJ Fijian|FK Falkland Islander|FM Micronesian|FO Faroese|FR French|GA Gabonese|GB British|GD Grenadian
GE Georgian|GF French Guianese|GG Guernsey|GH Ghanaian|GI Gibraltarian|GL Greenlandic/Greenlander
GM Gambian|GN Guinean|GP Guadeloupean|GQ Equatorial Guinean/Equatoguinean|GR Greek/Hellenic
GT Guatemalan|GU Guamanian|GW Bissau-Guinean|GY Guyanese|HK Hongkonger/Hong Kong|HN Honduran|HR Croatian
HT Haitian|HU Hungarian|ID Indonesian|IE Irish|IL Israeli|IM Manx|IN Indian|IQ Iraqi|IR Iranian
IS Icelandic|IT Italian|JE Jersey|JM Jamaican|JO Jordanian|JP Japanese|KE Kenyan|KG Kyrgyzstani/Kyrgyz
KH Cambodian|KI I-Kiribati|KM Comoran/Comorian|KN Kittitian or Nevisian|KP North Korean|KR South Korean
KW Kuwaiti|KY Caymanian|KZ Kazakhstani/Kazakh|LA Lao/Laotian|LB Lebanese|LC Saint Lucian
LI Liechtensteiner|LK Sri Lankan|LR Liberian|LS Basotho|LT Lithuanian|LU Luxembourgish/Luxembourger
LV Latvian|LY Libyan|MA Moroccan|MC Monégasque/Monacan|MD Moldovan|ME Montenegrin|MF Saint-Martinoise
MG Malagasy|MH Marshallese|MK Macedonian/North Macedonian|ML Malian|MM Burmese|MN Mongolian|MO Macanese
MP Northern Marianan|MQ Martinican/Martiniquais|MR Mauritanian|MS Montserratian|MT Maltese|MU Mauritian
MV Maldivian|MW Malawian|MX Mexican|MY Malaysian|MZ Mozambican|NA Namibian|NC New Caledonian|NE Nigerien
NF Norfolk Islander|NG Nigerian|NI Nicaraguan|NL Dutch/Netherlandic|NO Norwegian|NP Nepali/Nepalese
NR Nauruan|NU Niuean|NZ New Zealander|OM Omani|PA Panamanian|PE Peruvian|PF French Polynesian
PG Papua New Guinean/Papuan|PH Filipino/Philippine|PK Pakistani|PL Polish|PM Saint-Pierrais
PN Pitcairn Islander|PR Puerto Rican|PS Palestinian|PT Portuguese|PW Palauan|PY Paraguayan|QA Qatari
RE Réunionese/Réunionnais|RO Romanian|RS Serbian|RU Russian|RW Rwandan|SA Saudi/Saudi Arabian
SB Solomon Islander|SC Seychellois|SD Sudanese|SE Swedish|SG Singaporean|SH Saint Helenian|SI Slovenian
SJ Svalbard|SK Slovak|SL Sierra Leonean|SM Sammarinese|SN Senegalese|SO Somali|SR Surinamese
SS South Sudanese|ST São Toméan|SV Salvadoran|SX Sint Maartener|SY Syrian|SZ Swazi|TC Turks Islander
TD Chadian|TG Togolese|TH Thai|TJ Tajikistani/Tajik|TK Tokelauan|TL Timorese|TM Turkmen|TN Tunisian
TO Tongan|TR Turkish|TT Trinidadian or Tobagonian|TV Tuvaluan|TW Taiwanese|TZ Tanzanian|UA Ukrainian
UG Ugandan|US American|UY Uruguayan|UZ Uzbekistani/Uzbek|VA Vatican|VC Saint Vincentian|VE Venezuelan
VG British Virgin Islander|VI U.S. Virgin Islander|VN Vietnamese|VU Vanuatuan|WF Wallisian or Futunan
WS Samoan|XK Kosovar/Kosovan|YE Yemeni/Yemenite|YT Mahoran|ZA South African|ZM Zambian|ZW Zimbabwean`;

/** Other names of whole countries, as keys. */
const ALSO: Record<string, string> = {
  'united states of america': 'US',
  'united states of america usa': 'US',
  'united states of america the': 'US',
  'united states usa': 'US',
  'united states us': 'US',
  usa: 'US',
  'united kingdom of great britain and northern ireland': 'GB',
  'united kingdom of great britain and northern ireland the': 'GB',
  'united kingdom uk': 'GB',
  'united kingdom gb': 'GB',
  'great britain': 'GB',
  britain: 'GB',
  uk: 'GB',
  uae: 'AE',
  'united arab emirates uae': 'AE',
  'netherlands the': 'NL',
  'the netherlands': 'NL',
  holland: 'NL',
  'republic of ireland': 'IE',
  'czech republic': 'CZ',
  'slovak republic': 'SK',
  'russian federation': 'RU',
  'korea republic of': 'KR',
  'republic of korea': 'KR',
  'korea south': 'KR',
  'korea democratic peoples republic of': 'KP',
  'korea north': 'KP',
  'viet nam': 'VN',
  turkey: 'TR',
  turkiye: 'TR',
  'iran islamic republic of': 'IR',
  'syrian arab republic': 'SY',
  'moldova republic of': 'MD',
  'tanzania united republic of': 'TZ',
  'venezuela bolivarian republic of': 'VE',
  'bolivia plurinational state of': 'BO',
  'taiwan province of china': 'TW',
  'lao peoples democratic republic': 'LA',
  'brunei darussalam': 'BN',
  macedonia: 'MK',
  swaziland: 'SZ',
  'cape verde': 'CV',
  'ivory coast': 'CI',
  burma: 'MM',
  myanmar: 'MM',
  'hong kong': 'HK',
  macao: 'MO',
  macau: 'MO',
  palestine: 'PS',
  'palestine state of': 'PS',
  'east timor': 'TL',
  'congo democratic republic of the': 'CD',
  'congo the democratic republic of the': 'CD',
  'democratic republic of the congo': 'CD',
  'congo republic of the': 'CG',
  'republic of the congo': 'CG',
  'gambia the': 'GM',
  'bahamas the': 'BS',
};

/** Parts of a country that questions name, but that are not the country itself. */
const PARTS: Record<string, string> = {
  'northern ireland': 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
};

/** English names that are clearer than the browser's. */
const CLEARER: Record<string, string> = {
  CD: 'Democratic Republic of the Congo',
  CG: 'Republic of the Congo',
  HK: 'Hong Kong',
  MM: 'Myanmar',
  MO: 'Macao',
  PS: 'Palestine',
  TR: 'Turkey',
};

/** Names that also are a place elsewhere or a person, so a sentence may not mean the country. */
const UNSURE_IN_TEXT = new Set(['georgia', 'jersey', 'chad']);
/** Longer names that hold a country's name but are no country. */
const NOT_A_COUNTRY =
  / (?:new (?:mexico|jersey|england)|south wales|east africa|north america|south america|latin america) /g;

/** In words: "united kingdom of great britain and northern ireland". */
const LONGEST_NAME = 8;

const LANGUAGES = ['en', 'de', 'fr', 'es', 'nl', 'it', 'pt'];

interface Names {
  /** A country's code by any of its names. */
  byName: Map<string, string>;
  byNationality: Map<string, string>;
  nationalities: Map<string, string[]>;
  /** Names safe to look for in a sentence: no codes, and parts of countries too. */
  inText: Map<string, string>;
}
let names: Names | null = null;

function load(): Names {
  if (names) return names;
  const byName = new Map<string, string>();
  const byNationality = new Map<string, string>();
  const nationalities = new Map<string, string[]>();
  const entries = NATIONALITIES.trim()
    .split(/[|\n]/)
    .map((entry) => [entry.slice(0, 2), entry.slice(3).split('/')] as const);
  for (const [code, words] of entries) {
    nationalities.set(code, words);
    for (const word of words) byNationality.set(plainWords(word), code);
  }
  const doubtful = new Set<string>();
  for (const language of LANGUAGES)
    for (const style of language === 'en' ? (['long', 'short'] as const) : (['long'] as const)) {
      const regions = new Intl.DisplayNames([language], { type: 'region', style });
      for (const [code] of entries) {
        const name = plainWords(regions.of(code) ?? '');
        if (name === '' || name === code.toLowerCase()) continue;
        if ((byName.get(name) ?? code) !== code) doubtful.add(name);
        byName.set(name, code);
      }
    }
  for (const name of doubtful) byName.delete(name);
  for (const [name, code] of Object.entries(ALSO)) byName.set(name, code);
  const inText = new Map(
    [...byName, ...Object.entries(PARTS)].filter(([name]) => name.length > 3 || name in ALSO),
  );
  names = { byName, byNationality, nationalities, inText };
  return names;
}

/** A country's English name. */
export function countryName(code: string): string {
  return (
    CLEARER[code] ??
    new Intl.DisplayNames(['en'], { type: 'region', fallback: 'code' }).of(code) ??
    code
  );
}

/** A citizen's nationality in English: "German". */
export const nationalityOf = (code: string): string | null =>
  load().nationalities.get(code)?.[0] ?? null;

/** The country an option stands for: its name in a common language, its code, or its nationality. */
export function countryOfOption(option: string): string | null {
  const { byName, byNationality, nationalities } = load();
  const plain = option.replace(/\+[\d\s-]+/g, ' ').trim();
  const key = plainWords(plain);
  const found = byName.get(key) ?? byNationality.get(key);
  if (found) return found;
  if (/^[A-Z]{2}$/.test(plain)) return nationalities.has(plain) ? plain : null;
  // "United Kingdom (UK)", "Germany (Deutschland)"; not "United States (California)".
  const short = byName.get(plainWords(plain.replace(/\([^)]*\)/g, ' '))) ?? null;
  const inside = [...plain.matchAll(/\(([^)]*)\)/g)].map(([, words = '']) => words.trim());
  const repeats = inside.every(
    (words) =>
      byName.get(plainWords(words)) === short ||
      words === short ||
      /^(?:the|republic(?: of)?|any|all|anywhere)?$/i.test(words),
  );
  return repeats ? short : null;
}

/** The option that is this country, when exactly one is. */
export function countryOption(options: string[], code: string): string | null {
  const same = options.filter((option) => countryOfOption(option) === code);
  return same.length === 1 ? same[0]! : null;
}

export interface Named {
  code: string;
  /** False when only a part of the country is named ("Scotland"). */
  whole: boolean;
}

/**
 * The countries a sentence names, and the sentence with COUNTRY in their place. `likely` are countries a
 * name with two meanings may stand for ("Georgia" for a job there).
 */
export function countriesIn(key: string, likely: string[]): { named: Named[]; rest: string } {
  const { inText } = load();
  const named: Named[] = [];
  const rest: string[] = [];
  const words = ` ${key} `.replace(NOT_A_COUNTRY, ' elsewhere ').trim().split(' ');
  for (let at = 0; at < words.length;) {
    // The longest name first: "papua new guinea" before "guinea".
    let length = Math.min(LONGEST_NAME, words.length - at);
    let code: string | undefined;
    let name = '';
    for (; length > 0; length--) {
      name = words.slice(at, at + length).join(' ');
      code = inText.get(name);
      if (code && UNSURE_IN_TEXT.has(name) && !likely.includes(code)) code = undefined;
      if (code) break;
    }
    if (code) named.push({ code, whole: !(name in PARTS) });
    rest.push(code ? 'COUNTRY' : words[at]!);
    at += code ? length : 1;
  }
  return { named, rest: rest.join(' ') };
}

/** The text with AT_ and the country's code in place of a nationality: "irish" → "AT_IE". */
export function nationalitiesIn(key: string): string {
  const { byNationality } = load();
  const words = key.split(' ');
  const out: string[] = [];
  for (let at = 0; at < words.length;) {
    // Short names are words of their own in some language.
    const length = [2, 1].find((count) => {
      const name = words.slice(at, at + count).join(' ');
      return at + count <= words.length && name.length > 3 && byNationality.has(name);
    });
    const name = words.slice(at, at + (length ?? 1)).join(' ');
    out.push(length ? `AT_${byNationality.get(name)}` : name);
    at += length ?? 1;
  }
  return out.join(' ');
}

const EU = new Set(
  'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '),
);
export const inEU = (code: string) => EU.has(code);
/** In the EEA or bound to it, but not in the EU. */
export const nearEU = (code: string) => ['IS', 'LI', 'NO', 'CH'].includes(code);

const EURO = 'AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ');
const CURRENCIES: Record<string, string> = {
  AE: 'AED',
  AU: 'AUD',
  BR: 'BRL',
  CA: 'CAD',
  CH: 'CHF',
  CZ: 'CZK',
  DK: 'DKK',
  GB: 'GBP',
  HK: 'HKD',
  HU: 'HUF',
  IL: 'ILS',
  IN: 'INR',
  JP: 'JPY',
  MX: 'MXN',
  NO: 'NOK',
  NZ: 'NZD',
  PL: 'PLN',
  QA: 'QAR',
  RO: 'RON',
  SA: 'SAR',
  SE: 'SEK',
  SG: 'SGD',
  US: 'USD',
  ZA: 'ZAR',
  ...Object.fromEntries(EURO.map((code) => [code, 'EUR'])),
};
/** The currency a country pays in; null when not listed here. */
export const currencyOf = (country: string): string | null => CURRENCIES[country] ?? null;
