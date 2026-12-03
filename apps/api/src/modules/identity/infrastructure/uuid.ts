const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a value can be compared with a uuid column; Postgres errors on any other text. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}
