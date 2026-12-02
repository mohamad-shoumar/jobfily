/**
 * Regions (states, provinces, nations) a board writes after a city: ISO 3166-2 code, then its names
 * and abbreviations, "|" between them. Hand-kept. Only countries whose boards write
 * "City, Region" with no country after it are here; "Paris, Île-de-France, France" names its
 * country anyway. Order matters for a shared abbreviation with no city to settle it: the country
 * listed first wins ("SC" after an unknown town is South Carolina).
 */
export const REGION_NAMES = `
US-AL Alabama|AL|Ala
US-AK Alaska|AK
US-AZ Arizona|AZ|Ariz
US-AR Arkansas|AR|Ark
US-CA California|CA|Calif|Cali
US-CO Colorado|CO|Colo
US-CT Connecticut|CT|Conn
US-DE Delaware|DE
US-DC District of Columbia|DC|Washington DC|Washington D.C.
US-FL Florida|FL|Fla
US-GA Georgia|GA
US-HI Hawaii|HI
US-ID Idaho|ID
US-IL Illinois|IL|Ill
US-IN Indiana|IN
US-IA Iowa|IA
US-KS Kansas|KS|Kan
US-KY Kentucky|KY
US-LA Louisiana|LA
US-ME Maine|ME
US-MD Maryland|MD
US-MA Massachusetts|MA|Mass
US-MI Michigan|MI|Mich
US-MN Minnesota|MN|Minn
US-MS Mississippi|MS
US-MO Missouri|MO
US-MT Montana|MT
US-NE Nebraska|NE|Neb
US-NV Nevada|NV|Nev
US-NH New Hampshire|NH
US-NJ New Jersey|NJ
US-NM New Mexico|NM
US-NY New York|NY|New York State
US-NC North Carolina|NC
US-ND North Dakota|ND
US-OH Ohio|OH
US-OK Oklahoma|OK|Okla
US-OR Oregon|OR|Ore
US-PA Pennsylvania|PA|Penn
US-RI Rhode Island|RI
US-SC South Carolina|SC
US-SD South Dakota|SD
US-TN Tennessee|TN|Tenn
US-TX Texas|TX|Tex
US-UT Utah|UT
US-VT Vermont|VT
US-VA Virginia|VA
US-WA Washington|WA|Wash|Washington State
US-WV West Virginia|WV
US-WI Wisconsin|WI|Wis
US-WY Wyoming|WY
CA-AB Alberta|AB
CA-BC British Columbia|BC
CA-MB Manitoba|MB
CA-NB New Brunswick|NB
CA-NL Newfoundland and Labrador|Newfoundland|NL
CA-NS Nova Scotia|NS
CA-ON Ontario|ON
CA-PE Prince Edward Island|PE|PEI
CA-QC Quebec|Québec|QC
CA-SK Saskatchewan|SK
CA-NT Northwest Territories|NT
CA-YT Yukon|YT
AU-NSW New South Wales|NSW
AU-VIC Victoria|VIC
AU-QLD Queensland|QLD
AU-WA Western Australia|WA
AU-SA South Australia|SA
AU-TAS Tasmania|TAS
AU-ACT Australian Capital Territory|ACT
AU-NT Northern Territory|NT
IN-KA Karnataka
IN-MH Maharashtra
IN-TN Tamil Nadu
IN-TG Telangana
IN-UP Uttar Pradesh
IN-HR Haryana
IN-DL Delhi|NCR|Delhi NCR
IN-KL Kerala
IN-GJ Gujarat
IN-WB West Bengal
IN-RJ Rajasthan
IN-AP Andhra Pradesh
IN-MP Madhya Pradesh
IN-OR Odisha
IN-GA Goa
BR-SP São Paulo|SP
BR-RJ Rio de Janeiro|RJ
BR-MG Minas Gerais|MG
BR-RS Rio Grande do Sul|RS
BR-SC Santa Catarina|SC
BR-PR Paraná
BR-DF Distrito Federal|DF
BR-PE Pernambuco|PE
GB-ENG England
GB-SCT Scotland
GB-WLS Wales
GB-NIR Northern Ireland
DE-BY Bavaria|Bayern
DE-BW Baden-Württemberg
DE-NW North Rhine-Westphalia|Nordrhein-Westfalen|NRW
DE-HE Hesse|Hessen
DE-NI Lower Saxony|Niedersachsen
DE-SN Saxony|Sachsen
ES-CT Catalonia|Cataluña|Catalunya
`;
