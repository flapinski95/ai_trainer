export const entryPrompts = {
  workout: "Przeanalizuj dogłębnie ten trening.",
  drift: "Czy w tym treningu widać dryf tętna? Porównaj odcinki o podobnym wysiłku.",
  segments: "Porównaj odcinki tego treningu. Gdzie zmieniła się intensywność?",
  next: "Co ten trening oznacza dla mojej następnej jednostki?",
  recovery: "Przeanalizuj moją ostatnią regenerację na tle mojej bazy. Co to oznacza dla najbliższego treningu?",
} as const;

export function coachEntry(entry: keyof typeof entryPrompts, activityId?: string, provider?: "strava" | "garmin", date?: string) {
  const params = new URLSearchParams(activityId ? { activityId, entry } : { entry });
  if (activityId && provider) params.set("activityProvider", provider);
  if (entry === "recovery" && date) params.set("date", date);
  return `/chat?${params}`;
}
