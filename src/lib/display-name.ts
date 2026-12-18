/** Email addresses are account identifiers, never public sender names. */
export function displayName(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const name = candidate.trim();
    if (name && Array.from(name).length <= 80 && !/^[^\s@]+@[^\s@]+$/.test(name)) return name;
  }
  return null;
}
