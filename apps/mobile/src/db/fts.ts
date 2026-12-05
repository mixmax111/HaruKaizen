const FTS5_BOOLEAN_OPERATORS = new Set(['AND', 'OR', 'NOT', 'NEAR']);

/**
 * Sanitizes an arbitrary user search string into safe FTS5 quoted prefix tokens (`"tok"*`).
 * Strips FTS5 syntax punctuation/operators (`" * ( ) : ^ - +`) and standalone boolean keywords
 * (`AND`, `OR`, `NOT`, `NEAR`) while preserving Unicode letters and digits for `unicode61`.
 *
 * Returns `null` when no searchable tokens remain so callers can return `[]` without executing `MATCH ''`.
 */
export function sanitizeFtsQuery(rawQuery: string | null | undefined): string | null {
  if (typeof rawQuery !== 'string') {
    return null;
  }

  const normalized = rawQuery.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!normalized) {
    return null;
  }

  const tokens = normalized
    .split(/\s+/)
    .map((token) => token.replace(/"/g, '').trim())
    .filter((token) => token.length > 0 && !FTS5_BOOLEAN_OPERATORS.has(token));

  if (tokens.length === 0) {
    return null;
  }

  return tokens.map((token) => `"${token}"*`).join(' ');
}
