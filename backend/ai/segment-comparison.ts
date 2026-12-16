export function compareSegmentTimes(current: number | undefined, previous: number | undefined) {
  if (current === undefined || previous === undefined
    || !Number.isFinite(current) || !Number.isFinite(previous) || current <= 0 || previous <= 0) return null;
  const secondsSaved = previous - current;
  return { secondsSaved: Math.round(secondsSaved * 100) / 100,
    timeReductionPercent: Math.round(secondsSaved / previous * 10_000) / 100 };
}
