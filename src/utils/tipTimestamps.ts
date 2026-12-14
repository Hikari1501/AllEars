import { TipTimestampRange, TipTimestampValue } from '../types';

export function normalizeTipTimestamp(
  item: TipTimestampValue | null | undefined
): TipTimestampRange | null {
  if (item === null || item === undefined) return null;

  if (typeof item === 'number') {
    if (!Number.isFinite(item) || item < 0) return null;
    return { start: item };
  }

  if (typeof item === 'object') {
    const startVal = Number(item.start);
    if (!Number.isFinite(startVal) || startVal < 0) return null;

    if (item.end !== undefined && item.end !== null) {
      const endVal = Number(item.end);
      if (Number.isFinite(endVal) && endVal >= startVal) {
        return endVal > startVal ? { start: startVal, end: endVal } : { start: startVal };
      }
    }

    return { start: startVal };
  }

  return null;
}

export function getTipTimestampStart(item: TipTimestampValue): number {
  const norm = normalizeTipTimestamp(item);
  return norm ? norm.start : 0;
}

export function getTipTimestampEnd(item: TipTimestampValue): number {
  const norm = normalizeTipTimestamp(item);
  if (!norm) return 0;
  return norm.end !== undefined && norm.end >= norm.start ? norm.end : norm.start;
}

export function normalizeTipTimestamps(
  list?: TipTimestampValue[] | null
): TipTimestampRange[] {
  if (!Array.isArray(list) || list.length === 0) return [];

  const normalized = list
    .map((item) => normalizeTipTimestamp(item))
    .filter((item): item is TipTimestampRange => item !== null);

  normalized.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return (a.end ?? a.start) - (b.end ?? b.start);
  });

  const deduped: TipTimestampRange[] = [];
  for (const item of normalized) {
    const exists = deduped.some(
      (existing) =>
        existing.start === item.start &&
        (existing.end ?? null) === (item.end ?? null)
    );
    if (!exists) {
      deduped.push(item);
    }
  }

  return deduped;
}

export function formatTipTimestampRange(
  item: TipTimestampValue,
  formatSecFn: (seconds?: number | null) => string | null
): string {
  const norm = normalizeTipTimestamp(item);
  if (!norm) return formatSecFn(0) || '00:00';

  const startLabel = formatSecFn(norm.start) || '00:00';
  if (norm.end !== undefined && norm.end > norm.start) {
    return `${startLabel} - ${formatSecFn(norm.end) || '00:00'}`;
  }
  return startLabel;
}

export function getEmbedTimestampFromTips(
  list?: TipTimestampValue[] | null
): number | null {
  const sorted = normalizeTipTimestamps(list);
  if (sorted.length === 0) return null;
  const last = sorted[sorted.length - 1];
  return last.end !== undefined && last.end >= last.start ? last.end : last.start;
}
