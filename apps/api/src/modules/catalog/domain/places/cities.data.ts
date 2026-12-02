/**
 * Cities a board writes with no country after them ("London", "Tel Aviv", "Bengaluru"), with the
 * country they mean: ISO code, then city names, "|" between them. Matching ignores case, accents
 * and dots.
 *
 * Built once (2026-12-01) from the 2026-11-28 bulk crawl (Greenhouse, Ashby, Lever, Workable),
 * reading only places the boards themselves wrote with a country: "City, Country", "City, ST" with a
 * US state, Ashby's structured address, Workable's city and country fields. The rule: written bare
 * at least 3 times, and at least 75% of its mentions name this country. Hand-kept from here on.
 *
 * Changed by hand after the build, each for a reason outside the tune set:
 * - Added though under the bar, for the place most boards mean: Manchester, Birmingham,
 *   Nottingham, Southampton (GB), Vienna (AT), Geneva (CH), Rome (IT), Valencia (ES), Brisbane (AU),
 *   Lima (PE), Wellington (NZ), Minsk (BY), Moscow (RU), Darmstadt (DE), Den Haag (NL).
 * - Moved to the city most boards mean, where the crawl's mentions were US towns: Florence,
 *   Naples, Verona, Venice (IT). "Venice, CA" still reads as the US: a state beats the table.
 * - Added as names of one US place: LA, SF, Bay Area, SF Bay Area, San Francisco Bay Area,
 *   Silicon Valley, Orange County, Los Angeles County.
 * - Left out though over the bar, since several famous places share the name or it is a
 *   common word: Cambridge, Oxford, Reading, Brighton, Newcastle, Springfield, Richmond,
 *   Victoria, Kingston, Hamilton, Portland, Columbus, Mobile, Orange, Media, Liberty and similar.
 */
export const CITY_NAMES = `
US San Francisco|New York City|Los Angeles|Chicago|Boston|Austin|Seattle|Denver|Palo Alto|Atlanta
US Dallas|Houston|Sunnyvale|San Jose|San Mateo|Nyc|Miami|Phoenix|Las Vegas|Philadelphia
US Mountain View|Charlotte|Mesa|San Diego|Salt Lake City|Brooklyn|Raleigh|Detroit|Santa Clara
US Nashville|Minneapolis|Indianapolis|Redwood City|Tampa|El Segundo|Scottsdale|Glendale|Pittsburgh
US Tempe|Bellevue|Fort Worth|St Louis|Arlington|Bronx|Irvine|Henderson|Orlando|Kansas City
US Scotts Valley|San Antonio|Plano|Alameda|Sacramento|Ann Arbor|Cincinnati|Oakland|Queens
US Providence|Chandler|Milpitas|Durham|Gilbert|Brownsville|Brentwood|Chattanooga|Woburn
US Jacksonville|Charleston|Berkeley|Dover|Manhattan|Wilmington|Sarasota|Beverly Hills|Addison
US Baltimore|San Carlos|Cleveland|Rockville|Queen Creek|Fort Lauderdale|Long Beach|Oklahoma City
US Jersey City|Tucson|Boulder|Fremont|Peoria|Burlington|Boynton Beach|Century City|Toms River
US Staten Island|Reston|Lexington|Menlo Park|Buffalo|Alexandria|Emeryville|Stamford
US Colorado Springs|Omaha|Pasadena|Somerset|Land O' Lakes|Greensboro|Fayetteville|Boca Raton
US Newark|Oxnard|Santa Ana|Albuquerque|Milwaukee|Framingham|Herndon|Foster City
US Santa Monica|Allentown|Oak Ridge|Danvers|Cypress|Missouri City|Oceanside|Cupertino|Frisco
US Sugar Land|Larkspur|Paterson|Greenville|Honolulu|Boise|Louisville|Syracuse|Lehi|Katy|Corona
US Middletown|Gaithersburg|Winston Salem|New Orleans|Spokane|Riverside|Worcester|Webster
US Port St Lucie|Coral Springs|Smyrna|Hurst|Ellenton|Springville|Taylorsville|Fort Myers|Plymouth
US Orem|Bradenton|Willingboro|Laveen|Scotch Plains|Torrance|Midland
US Fort Collins|Falls Church|St Petersburg|Goodyear|Asheville|Lewisville|Winchester
US Exeter|Salisbury|Williamsburg|Kissimmee|Desoto|Redlands|Madison|Tysons|Lancaster|Hayward
US Bentonville|Temecula|Grants Pass|Moreno Valley|Hanscom Afb|Rosenberg|Oak Grove|Dfw|Norfolk
US Knoxville|Ogden|Hilo|Palm Desert|Avondale|Riverview|Encinitas|Whittier
US Warminster|Lake Elsinore|Cave Creek|Pennsauken
US Memphis|Chantilly|El Paso|Casa Grande|Grand Rapids|Bedford|Denton|Chester|Palm Beach Gardens
US Saint Louis|Fullerton|Layton|Joplin|Murrieta|Mount Laurel|Freehold|Lutz|Jurupa Valley|Bountiful
US Huntsville|Los Altos|Portsmouth|Cherry Hill|Santa Barbara|Idaho Falls|Palm Springs
US Rancho Santa Margarita|Los Alamos|Bethesda|Walnut Creek|Des Moines|Alpharetta|Burlingame
US Little Rock|Harrisburg|Fairfax|Charlottesville|Sterling|Camden|Cheyenne|Ventura
US Rye Brook|Wakefield|Saint Petersburg|Palm Harbor|Lansdale|Mapbox Us
US Somerville|Mclean|New Haven|Baton Rouge|Irving|San Luis Obispo|Murray|Medford|Clifton
US San Marcos|New Castle|Saugus|American Fork|Pearland|San Clemente|Tampa Bay
US Littleton|Virginia Beach|Overland Park|Princeton|Nashua|Billerica|Woodbridge
US Braintree|Anchorage|Towson|Meridian|Willow Grove|Delray Beach|Sterling Heights
US Northampton|Kensington|Stratford|Waltham|Everett|Playa Vista|Rochester|King Of Prussia
US Research Triangle Park|Hickory|Amarillo|Livingston|Santa Rosa|Billings|Hartford|Lakewood
US Roanoke|Vineland|Newton|Baytown|Stafford|Fond Du Lac|Scranton|Newport
US Bloomfield|Moorestown|Exton|Malden|Lewes|Macomb|Tulsa|Pueblo
US Akron|Roseville|Fresno|Newport Beach|Toledo|Stockton|Modesto|Natick|Bakersfield
US Mooresville|Missoula|Draper|Williamsport|Bloomsburg|Humble|Edison|Shrewsbury
US Egg Harbor Township|Casper|Los Gatos|Peterborough|Aspen|Sierra Vista|Gillette|Marlborough
US Dorchester|Sausalito|Westminster|Fort Belvoir|Greenwich|Bend|Albany|Hanover|Bozeman|Augusta
US San Ramon|Bethlehem|Burbank|Oak Brook|Lowell|Culver City|Fontana|Brownwood|Folsom|Santa Fe
US Paramus|Glen Burnie|Milford|Danville|Woodbury|Chapel Hill|Taunton|Monroeville|Doylestown
US Carlisle|Johnstown|Pottstown|Haverhill|Berkeley Heights|Gloucester
US Mount Airy|Childress|Hazleton|Reno|Broomfield|Watertown
US Montpelier|Eugene|Yonkers|Corpus Christi|Duluth|Pensacola|Piscataway|Centennial
US Carlsbad|Harlingen|Tacoma|Midlothian|Elyria|Lawrence|Tallahassee
US Thousand Oaks|Calabasas|Dedham|Bowie|Mansfield|Thornton|Park City|Abilene|Laguna Niguel
US Las Cruces|Wyomissing|Brockton|Hyannis|Van Nuys|Wenatchee|Dartmouth|Gastonia|Berwyn
US Westchester|Tinton Falls|Pittsburg|Norristown|Carlin|Waipahu|Blairsville|Rutland
US Middleburg|Sewell|San Fernando|Southport|Brattleboro|Philadephia
US Bolling Afb|Hawthorne|Vail|Manassas|Sioux Falls|Waco|Ashburn|Montgomery
US Chesterfield|Rock Hill|Morgantown|Westport|Frederick|Valparaiso|Clearwater|Benson|Andover
US Morrisville|Greenwood|Garland|Hoboken|Rancho Cucamonga|Fairfield|Hutto|Tigard|Hauppauge
US Chula Vista|Smithfield|Vernon|Livermore|Pikesville|Hendersonville|Dearborn|Falmouth|Aventura
US Bismarck|Chambersburg|Cottonwood Heights|Montrose|Clayton|Bensalem|Millsboro|Beverly
US Selinsgrove|Northborough|Menomonee Falls|Fort Leonard Wood|Matthews|Burleson
US Kettering|Saint Cloud|Perth Amboy|Hubbard|Asheboro|Lihue|Evesham|Horsham
US San Fransisco|Foxborough|Crosby|Redmond|Huntington Beach|Kirkland|Dayton
US Greenfield|Cary|Marietta|Parsippany|Rio Rancho|Trenton|Green Bay|Provo|San Bernardino|Carmel
US Myrtle Beach|Peabody|Ocala|Pittston|Fredericksburg|Daly City|Englewood|Bridgewater|Hammonton
US Great Falls|Lafayette|Cumming|Sheridan|Saint Paul|Farmington Hills|Rapid City|New Bern
US Weymouth|Greensburg|Hampton|Huntington|Barre|Altoona|Coventry|Williston|Evanston|Easton|Edina
US Corte Madera|Short Hills|Ashland|Weatherford|Miami Beach|Stanford|Titusville|O'fallon
US Hackettstown|Uxbridge|Rocky Mount|Sunbury|Newtown Square|Prescott|Spring Valley|Seaford
US Deer Park|Beaver Falls|Glassboro|Shelby|Lewistown|Lakeway
US Dripping Springs|Huntingdon|Golden Valley|Branford|Medina|Middleborough|Rhome|Magnolia
US Cedar Creek|Bastrop|Annapolis|Garden Grove|Fort Meade
US Kearny|Plainfield|San Leandro|Roswell|Cedar Rapids|Tualatin|Eau Claire
US Evansville|Troy|Arvada|Murfreesboro|Mount Pleasant|Scott Afb|Hagerstown|Brooklyn Park
US Winston-salem|Sanford|Odenton|Romeoville|Santa Clarita|Homestead|Edgewater|Anaheim
US Secaucus|Hillsboro|Garden City|Morristown|Winter Park|Auburn|Encino|Helena|St Paul|Keene
US Rosslyn|Grand Prairie|Leominster|Holyoke|Norwell|Gresham|Kentwood|Clearfield|Dulles
US Lewiston|Meriden|Cedar Park|New Port Richey|Woodstock|Dallas-fort Worth|Conshohocken
US Pinecrest|Woonsocket|Kapolei|Fort Mill|Kailua|Kahului|Hackensack|Catlett|Antioch
US Fairbanks|Palmetto|Daytona Beach|Vallejo|La Vergne|Brainerd|Fishers|Stoughton|Forest Hill
US Elkton|Rosemead|Bennington|Pottsville|Miami Gardens|Waterford|Quakertown|Severna Park
US Durango|Presidio|Elmira|Mays Landing|Huntersville|Raeford|Annandale|Dunwoody
US Nolensville|Oro Valley|Butte|Acton|Blue Bell|Harwich|Lees Summit|Wayzata|Lewisburg
US Coconut Grove|Henrico|Hillsborough|Rosedale|Weston|Reidsville|Bad Axe|Kaneohe|Ewa Beach
US Kihei|Morganton|Grosse Pointe|Auburndale|Seguin|Red Rock|Fair Oaks
US Lampasas|New York
US Washington|Columbia|Lockhart|LA|SF|Bay Area|SF Bay Area|San Francisco Bay Area|Silicon Valley|Orange County|Los Angeles County
DE Munich|Hamburg|Frankfurt|Dusseldorf|Cologne|Stuttgart|Grafelfing|Munchen|Koln|Aachen|Hannover
DE Karlsruhe|Frankfurt Am Main|Dortmund|Bielefeld|Augsburg|Aalen|Leipzig|Nuremberg|Nurnberg
DE Heidelberg|Wurzburg|Essen|Bremen|Gottingen|Erfurt|Regensburg|Mainz|Tubingen|Dresden|Kassel
DE Kaiserslautern|Freiburg|Bundesweit|Koblenz|Heilbronn|Wiesbaden|Pforzheim
DE Braunschweig|Duisburg|Halle|Magdeburg|Potsdam|Oberhausen|Elsdorf|Monheim
DE Chemnitz|Saarbrucken|Wuppertal|Ludwigshafen Am Rhein|Berlin
GB London|Bristol|Leeds|Edinburgh|Belfast|Glasgow|Sheffield|Liverpool|Winnersh|Milton Keynes
GB Milton Park|Guildford|Solihull|Bradford|Wallingford|Basingstoke|Cardiff|Woking|Bournemouth
GB Maidenhead|Croydon|Leicester|Banbury|Newcastle Upon Tyne|Hemel Hempstead|Wolverhampton
GB Gateshead|Preston|Blackpool|Stoke-on-trent|Crawley|Macclesfield|Luton|Blackburn|Corby
GB Manchester|Birmingham
FR Toulouse|Lyon|Nantes|Bordeaux|Lille|Marseille|Strasbourg|Rennes|Montpellier|Nice|Orly|Annecy
FR Paris La Defense|Besancon|Massy|Metz|La Rochelle|Cannes|Biarritz|Niort|Mulhouse
FR Boulogne-billancourt|Tours|Nancy|Beziers|Mont-de-marsan|Rambouillet|Courbevoie
FR Meaux|Antibes|Limoges|Paris
CA Toronto|Montreal|Vancouver|Ottawa|Calgary|Edmonton|Mississauga|Toronto Gta|Kitchener
CA Kitchener-waterloo|Brossard|Halifax|St John's|Winnipeg|Gatineau|Quebec City|Sherbrooke|Burnaby
CA Regina|Laval|Moncton|Saskatoon|Longueuil|Barrie|Trois-rivieres
CA Surrey
IN Bengaluru|Bangalore|Hyderabad|Mumbai|Pune|Gurugram|Noida|Chennai|Gurgaon|New Delhi|Mohali
IN Coimbatore|Ahmedabad|Jaipur|Kolkata|Lucknow|Kochi|Surat
BR Curitiba|Campinas|Belo Horizonte|Salvador|Brasilia|Fortaleza|Manaus|Goiania|Porto Alegre
BR Florianopolis|Barueri|Sao Jose Dos Campos|Jundiai|Cuiaba|Joinville
NL Amsterdam|Delft|Rotterdam|Utrecht|The Hague|Eindhoven|Alkmaar|'s-hertogenbosch|Amersfoort
NL Enschede|Groningen|Leiden|Veenendaal|Breda
IT Milan|Turin|Bologna|Milano|Roma|Catania|Firenze|Pisa|Padua|Palermo|Ravenna|Modena|Cagliari|Rome
MX Mexico City|Ciudad De Mexico|Cdmx|Guadalajara|Monterrey|Tijuana|Queretaro|Puebla
MX Merida|Hermosillo
ES Barcelona|Madrid|Malaga|Saragossa|Bilbao|Zaragoza|Pamplona|Seville|Ubrique|Valencia
IL Tel Aviv|Herzliya|Raanana|Kfar Saba|Tel-aviv|Tlv|Ramat Gan|Tel Aviv-yafo|Holon|Givatayim
CH Zurich|Lausanne|Bern|Basel|St Gallen|Zug|Winterthur|Sankt Gallen|Geneve|Geneva
PL Warsaw|Krakow|Gdansk|Wroclaw|Warszawa|Poznan|Katowice|Lodz
AU Sydney|Melbourne|Perth|Canberra|Adelaide|Truganina|Bella Vista|Wollongong|Brisbane
PH Manila|Makati City|Makati|Cebu City|Taguig|Cebu|Dumaguete|Davao City|Quezon City
JP Tokyo|Osaka|Yokohama|Fukuoka|Keihanna|Nagoya
MY Kuala Lumpur|Johor Bahru|Johor Baru|Penang|Shah Alam|Selangor|Petaling Jaya|Subang Jaya
CN Shanghai|Shenzhen|Beijing|Guangzhou|Chengdu|Hangzhou|Nanjing
BE Brussels|Leuven|Antwerp|Ghent|Bruxelles|Gent|Antwerpen
NZ Auckland|Christchurch|Waikato|Northland|Southland|Wellington
AT Wien|Linz|Salzburg|Innsbruck|Graz|Vienna
SE Stockholm|Malmo|Gothenburg|Umea|Goteborg
UA Kyiv|Lviv|Dnipro|Odesa|Vinnytsia
RO Bucharest|Cluj-napoca|Timisoara|Iasi|Cluj
PT Lisbon|Porto|Lisboa
ID Jakarta|Surabaya|Medan|Batam
CZ Prague|Brno|Opatovice Nad Labem
TW Taipei|Taipei City|Hsinchu|Taoyuan
ZA Cape Town|Johannesburg|Pretoria|Durban
DK Copenhagen|Aarhus|Odense|Vejle
VN Ho Chi Minh City|Hanoi|Ho Chi Minh|Bac Ninh
NG Lagos|Ondo State|Oyo|Abuja
SG Singapore City|Singapore
KR Seoul|Pangyo|Busan
IE Dublin|Cork|Galway
AR Buenos Aires|Cordoba|Rosario
CO Bogota|Medellin|Barranquilla
BG Sofia|Varna
FI Helsinki|Espoo|Tampere
CY Limassol|Nicosia
SA Riyadh|Dammam|Jeddah
HR Zagreb|Split
NO Oslo|Bergen|Trondheim
PK Islamabad|Lahore|Karachi
LT Vilnius|Kaunas
AE Dubai|Abu Dhabi
TR Istanbul|Ankara
TH Bangkok|Chon Buri
HU Budapest|Gyor
RS Belgrade|Novi Sad
GR Athens|Thessaloniki
CL Santiago|Santiago De Chile
MA Rabat|Casablanca
NI Managua
KZ Almaty|Astana
BO Sucre|La Paz
EG Cairo
EE Tallinn
LV Riga
AZ Baku
AM Yerevan
GE Tbilisi
UY Montevideo
MD Chisinau
SK Bratislava
SI Ljubljana
KE Nairobi
QA Doha
LK Colombo
UZ Tashkent
TN Tunis
BD Dhaka
CI Abidjan
GT Guatemala City
DO Santo Domingo
PR San Juan
MU Ebene
IS Reykjavik
MK Skopje
AL Tirana
BA Sarajevo
SV San Salvador
DZ Algiers
JO Amman
KY Cayman
VE Caracas
LB Beirut
PY Asuncion
KH Phnom Penh
IQ Baghdad
KW Kuwait City
EC Quito
SR Paramaribo
HN Tegucigalpa
OM Muscat
BZ Belmopan
GH Accra
CR Heredia
UG Kampala
CD Kinshasa
SN Dakar
MT Birkirkara
ZM Lusaka
PE Lima
LU Luxembourg
HK Hong Kong
MC Monaco
PA Panama City
DE Darmstadt
BY Minsk
IT Florence|Naples|Verona|Venice
RU Moscow
GB Nottingham|Southampton
NL Den Haag
`;
