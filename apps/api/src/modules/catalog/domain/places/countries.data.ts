/**
 * ISO 3166-1 alpha-2 code, then the names a job board writes for that country, "|" between names.
 * Hand-kept. English names first, then other spellings boards really use (Brasil, Deutschland,
 * Türkiye). Matching ignores case, accents and dots, so "U.S." and "Turkiye" need no line of their own.
 * Kept as one text block so the table is data, not code.
 */
export const COUNTRY_NAMES = `
AD Andorra
AE United Arab Emirates|UAE|U.A.E.|Emirates
AF Afghanistan
AG Antigua and Barbuda
AL Albania|Shqipëria
AM Armenia
AO Angola
AR Argentina
AT Austria|Österreich
AU Australia
AZ Azerbaijan
BA Bosnia and Herzegovina|Bosnia & Herzegovina|Bosnia
BB Barbados
BD Bangladesh
BE Belgium|Belgique|België
BF Burkina Faso
BG Bulgaria
BH Bahrain
BJ Benin
BM Bermuda
BN Brunei
BO Bolivia
BR Brazil|Brasil
BS Bahamas|The Bahamas
BT Bhutan
BW Botswana
BY Belarus
BZ Belize
CA Canada
CD Democratic Republic of the Congo|DR Congo|DRC
CG Republic of the Congo|Congo
CH Switzerland|Schweiz|Suisse|Svizzera
CI Ivory Coast|Côte d'Ivoire|Cote dIvoire
CL Chile
CM Cameroon
CN China|PRC|Mainland China|中国
CO Colombia
CR Costa Rica
CU Cuba
CV Cape Verde|Cabo Verde
CY Cyprus
CZ Czech Republic|Czechia|Česko|Česká republika
DE Germany|Deutschland
DJ Djibouti
DK Denmark|Danmark
DO Dominican Republic|República Dominicana
DZ Algeria
EC Ecuador
EE Estonia|Eesti
EG Egypt
ES Spain|España
ET Ethiopia
FI Finland|Suomi
FJ Fiji
FR France
GA Gabon
GB United Kingdom|UK|U.K.|Great Britain|Britain
GE Georgia|Sakartvelo
GH Ghana
GI Gibraltar
GR Greece|Ελλάδα|Hellas
GT Guatemala
GU Guam
GY Guyana
HK Hong Kong|Hong Kong SAR|Hong Kong S.A.R.|HKSAR
HN Honduras
HR Croatia|Hrvatska
HT Haiti
HU Hungary|Magyarország
ID Indonesia
IE Ireland|Republic of Ireland|Éire
IL Israel
IM Isle of Man
IN India|Bharat
IQ Iraq
IR Iran
IS Iceland
IT Italy|Italia
JE Jersey
JM Jamaica
JO Jordan
JP Japan|日本
KE Kenya
KG Kyrgyzstan
KH Cambodia
KR South Korea|Korea|Republic of Korea|Korea, Republic of|대한민국|한국
KW Kuwait
KY Cayman Islands
KZ Kazakhstan
LA Laos
LB Lebanon
LI Liechtenstein
LK Sri Lanka
LR Liberia
LS Lesotho
LT Lithuania|Lietuva
LU Luxembourg
LV Latvia|Latvija
LY Libya
MA Morocco|Maroc
MC Monaco
MD Moldova
ME Montenegro
MG Madagascar
MK North Macedonia|Macedonia
ML Mali
MM Myanmar|Burma
MN Mongolia
MO Macau|Macao
MT Malta
MU Mauritius
MV Maldives
MW Malawi
MX Mexico|México
MY Malaysia
MZ Mozambique
NA Namibia
NE Niger
NG Nigeria
NI Nicaragua
NL Netherlands|The Netherlands|Nederland|Holland
NO Norway|Norge
NP Nepal
NZ New Zealand|Aotearoa
OM Oman
PA Panama|Panamá
PE Peru|Perú
PG Papua New Guinea
PH Philippines|The Philippines
PK Pakistan
PL Poland|Polska
PR Puerto Rico
PS Palestine|Palestinian Territories
PT Portugal
PY Paraguay
QA Qatar
RO Romania|România
RS Serbia|Srbija
RU Russia|Russian Federation
RW Rwanda
SA Saudi Arabia|KSA|Kingdom of Saudi Arabia
SC Seychelles
SD Sudan
SE Sweden|Sverige
SG Singapore
SI Slovenia|Slovenija
SK Slovakia|Slovak Republic|Slovensko
SL Sierra Leone
SM San Marino
SN Senegal
SO Somalia
SR Suriname
SV El Salvador
SY Syria
TG Togo
TH Thailand
TJ Tajikistan
TM Turkmenistan
TN Tunisia
TR Turkey|Türkiye
TT Trinidad and Tobago|Trinidad & Tobago
TW Taiwan|Taiwan, ROC
TZ Tanzania
UA Ukraine|Україна
UG Uganda
US United States|USA|U.S.|U.S.A.|United States of America|America|US of A
UY Uruguay
UZ Uzbekistan
VE Venezuela
VN Vietnam|Viet Nam
XK Kosovo
YE Yemen
ZA South Africa
ZM Zambia
ZW Zimbabwe
`;

/**
 * Two-letter codes read as a country only where a country goes ("CH - Zurich", "Seattle, WA, US",
 * "Remote US"), never right after a city, where "CA" or "IN" is a US state. ISO codes from the table
 * above count too; these are the extra ones boards write.
 */
export const COUNTRY_CODE_ALIASES = `UK GB`;
