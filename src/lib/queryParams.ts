export type SqlValue = string | number | boolean | null | string[];

/** Appends a bound parameter and returns its `$n` placeholder. */
export function pushParam(params: SqlValue[], value: SqlValue): string {
  params.push(value);
  return `$${params.length}`;
}

/** LIKE pattern that treats `%`, `_`, and `\` in user input as literals. */
export function containsPattern(raw: string): string {
  return `%${raw.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/**
 * Builds a parameterized PostgreSQL search condition for Places DB records.
 * Supports:
 * - Punctuation/spacing-insensitive multi-token matching (e.g. "g s" / "gs" -> "G.S. Public School")
 * - Read-only digit-stripped phone matching across primary/alt phones independently
 *   (e.g. "9811012345" or "09811012345" -> "+91 98110 12345") without touching stored numbers.
 */
export function buildPlacesSearchCondition(
  rawSearch: string,
  textColumns: string[],
  phoneColumns: string[],
  params: SqlValue[]
): string | null {
  const query = rawSearch.trim();
  if (!query) return null;

  const combinedTextExpr = `LOWER(CONCAT_WS(' ', ${[...textColumns, ...phoneColumns].map((c) => `COALESCE(${c}, '')`).join(', ')}))`;
  const normTextExpr = `REGEXP_REPLACE(${combinedTextExpr}, '[^a-z0-9]+', ' ', 'g')`;
  const compactTextExpr = `REGEXP_REPLACE(${combinedTextExpr}, '[^a-z0-9]+', '', 'g')`;

  const phoneMatchesForDigits = (digits: string): string[] => {
    const clauses: string[] = [];
    if (digits.length < 3 || phoneColumns.length === 0) return clauses;
    const p = pushParam(params, containsPattern(digits));
    for (const col of phoneColumns) {
      clauses.push(`REGEXP_REPLACE(COALESCE(${col}, ''), '[^0-9]+', '', 'g') LIKE ${p} ESCAPE '\\'`);
    }
    if (digits.startsWith('0') && digits.length >= 10) {
      const noZero = digits.replace(/^0+/, '');
      if (noZero.length >= 9) {
        const p2 = pushParam(params, containsPattern(noZero));
        for (const col of phoneColumns) {
          clauses.push(`REGEXP_REPLACE(COALESCE(${col}, ''), '[^0-9]+', '', 'g') LIKE ${p2} ESCAPE '\\'`);
        }
      }
    }
    return clauses;
  };

  const hasLetters = /[a-z]/i.test(query);
  const fullDigits = query.replace(/\D/g, '');
  if (!hasLetters && fullDigits.length >= 3) {
    const phoneOrs = phoneMatchesForDigits(fullDigits);
    const normFull = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (normFull) {
      const pNorm = pushParam(params, containsPattern(normFull));
      phoneOrs.push(`${normTextExpr} LIKE ${pNorm} ESCAPE '\\'`);
    }
    if (phoneOrs.length > 0) {
      return `(${phoneOrs.join(' OR ')})`;
    }
  }

  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const tokenAndClauses: string[] = [];
  for (const token of tokens) {
    const ors: string[] = [];
    const tokenHasLetters = /[a-z]/i.test(token);
    const tokenDigits = token.replace(/\D/g, '');
    if (!tokenHasLetters && tokenDigits.length >= 3) {
      ors.push(...phoneMatchesForDigits(tokenDigits));
    }

    const normTok = token.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (normTok) {
      const pTok = pushParam(params, containsPattern(normTok));
      ors.push(`${normTextExpr} LIKE ${pTok} ESCAPE '\\'`);
    }

    const compactTok = token.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (compactTok) {
      const pCompact = pushParam(params, containsPattern(compactTok));
      ors.push(`${compactTextExpr} LIKE ${pCompact} ESCAPE '\\'`);
    }

    if (ors.length === 0) {
      const pFallback = pushParam(params, containsPattern(token.toLowerCase()));
      ors.push(`${combinedTextExpr} LIKE ${pFallback} ESCAPE '\\'`);
    }

    tokenAndClauses.push(`(${ors.join(' OR ')})`);
  }

  return `(${tokenAndClauses.join(' AND ')})`;
}

/** Deduped non-empty ids safe to bind as a text array. */
export function asIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || id.length > 255) continue;
    seen.add(id);
  }
  return [...seen];
}
