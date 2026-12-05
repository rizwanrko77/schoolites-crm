/**
 * Shared read-only search normalization and activity classification helpers.
 * Never mutates stored phone numbers or database text values — normalization
 * is strictly computed in-memory during search comparisons.
 */

export function normalizeSearchText(val?: string | null): string {
  if (!val) return '';
  return val
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function compactSearchText(val?: string | null): string {
  if (!val) return '';
  return val.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function extractDigits(val?: string | null): string {
  if (!val) return '';
  return val.replace(/\D/g, '');
}

function phoneDigitsMatch(phoneDigitsList: string[], queryDigits: string): boolean {
  if (queryDigits.length < 3) return false;
  const trimmedZeroDigits =
    queryDigits.startsWith('0') && queryDigits.length >= 10
      ? queryDigits.replace(/^0+/, '')
      : '';

  return phoneDigitsList.some(
    (digits) =>
      digits.includes(queryDigits) ||
      (trimmedZeroDigits.length >= 9 && digits.includes(trimmedZeroDigits))
  );
}

/**
 * Matches a search query across text fields (punctuation- and spacing-insensitive,
 * e.g. "g s" / "gs" matches "G.S. Public School") and phone fields (digit-only matching,
 * e.g. "9811012345" or "09811012345" matches "+91 98110 12345" without altering stored phones).
 */
export function matchesSearchQuery(
  rawQuery: string,
  textFields: Array<string | null | undefined>,
  phoneFields: Array<string | null | undefined> = []
): boolean {
  const query = rawQuery.trim();
  if (!query) return true;

  const combinedRaw = [...textFields, ...phoneFields].filter(Boolean).join(' ');
  const normCombined = normalizeSearchText(combinedRaw);
  const compactCombined = compactSearchText(combinedRaw);
  const phoneDigitsList = phoneFields.map((p) => extractDigits(p)).filter(Boolean);

  // Pure/mostly numeric phone search across full query (handles spaces/dashes in pasted numbers)
  const hasLetters = /[a-z]/i.test(query);
  const fullDigits = extractDigits(query);
  if (!hasLetters && fullDigits.length >= 3) {
    if (phoneDigitsMatch(phoneDigitsList, fullDigits)) {
      return true;
    }
    const normFull = normalizeSearchText(query);
    if (normFull && normCombined.includes(normFull)) {
      return true;
    }
  }

  // Multi-token AND match across normalized text, compact acronyms, and phone digits
  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  return tokens.every((token) => {
    const tokenHasLetters = /[a-z]/i.test(token);
    const tokenDigits = extractDigits(token);
    if (!tokenHasLetters && tokenDigits.length >= 3 && phoneDigitsMatch(phoneDigitsList, tokenDigits)) {
      return true;
    }

    const normToken = normalizeSearchText(token);
    if (normToken && normCombined.includes(normToken)) {
      return true;
    }

    const compactToken = compactSearchText(token);
    if (compactToken && compactCombined.includes(compactToken)) {
      return true;
    }

    if (!normToken && !compactToken && tokenDigits.length < 3) {
      return combinedRaw.toLowerCase().includes(token.toLowerCase());
    }

    return false;
  });
}

export const UNWORKED_DB_STATUSES = new Set(['new', 'fresh', 'unassigned', 'assigned']);

export interface DbOutreachHistoryRow {
  place_id?: string | null;
  business_id?: string | null;
  action?: string | null;
  old_status?: string | null;
  new_status?: string | null;
}

/**
 * Classifies Places DB history rows for a given actor within Today (IST) into:
 * - New Outreach (first-ever movement/note out of unworked new/fresh/unassigned/assigned)
 * - Follow-ups (notes, callbacks, stage updates, or conversions on previously worked records)
 * Deduplicated per unique place so multiple edits on one place on the same day count cleanly.
 */
export function classifyDbOutreachSplit<T extends DbOutreachHistoryRow>(rowsChronologicalAsc: T[]) {
  const perPlaceType = new Map<string, 'new_outreach' | 'db_followup'>();

  const annotated = rowsChronologicalAsc.map((row) => {
    const key = String(row.business_id || row.place_id || '');
    const action = (row.action || '').toLowerCase();
    const oldSt = (row.old_status || '').toLowerCase();

    // Pure admin assignment events are not rep outreach calls
    if (action === 'assigned' || action === 'bulk_assigned') {
      return { ...row, activity_type: 'db_followup' as const, is_outreach: false };
    }

    const existingType = key ? perPlaceType.get(key) : undefined;
    if (existingType) {
      return { ...row, activity_type: existingType, is_outreach: true };
    }

    const startedFromUnworked = !oldSt || UNWORKED_DB_STATUSES.has(oldSt);
    const activityType: 'new_outreach' | 'db_followup' = startedFromUnworked
      ? 'new_outreach'
      : 'db_followup';

    if (key) {
      perPlaceType.set(key, activityType);
    }

    return { ...row, activity_type: activityType, is_outreach: true };
  });

  let newLeadsWorkedToday = 0;
  let dbFollowupsWorkedToday = 0;
  for (const kind of perPlaceType.values()) {
    if (kind === 'new_outreach') newLeadsWorkedToday++;
    else dbFollowupsWorkedToday++;
  }

  return {
    annotated,
    workedTodayUnique: perPlaceType.size,
    newLeadsWorkedToday,
    dbFollowupsWorkedToday,
    outreachActionsCount: annotated.filter((r) => r.is_outreach).length,
  };
}
