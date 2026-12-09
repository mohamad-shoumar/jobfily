/** One city from the city list: GeoNames cities with 15,000 people or more. */
export interface City {
  /** As written there, accents included: "São Paulo". */
  name: string;
  /** The same name in plain ASCII letters: "Sao Paulo". */
  asciiName: string;
  /** The state, province or region it is in (GeoNames admin1), or null when there is none. */
  region: string | null;
  /** ISO 3166-1 alpha-2, upper case. */
  country: string;
  population: number;
}
