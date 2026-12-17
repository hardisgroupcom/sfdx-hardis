// The 18-character form appends three characters to the case-sensitive ID.
export function samePackageId(first: unknown, second: unknown): boolean {
  if (typeof first !== 'string' || typeof second !== 'string' || !first || !second) {
    return false;
  }
  if (first === second) {
    return true;
  }
  const [short, long] = first.length < second.length ? [first, second] : [second, first];
  return short.length === 15 && long.length === 18 && /^[a-zA-Z0-9]+$/.test(long) && long.startsWith(short);
}
