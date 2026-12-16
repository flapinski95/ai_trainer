import { activityDiscipline } from "@/backend/workouts/activities";
import type { Workout } from "@/backend/workouts/model";

export const activityDate = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw",
});
export const distanceNumber = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });

export function activityHref(workout: Pick<Workout, "id" | "provider">) {
  return `/activities/${encodeURIComponent(workout.id)}?provider=${workout.provider}`;
}

export function activitySport(sport: string) {
  const discipline = activityDiscipline(sport);
  return discipline === "cycling" ? "Kolarstwo" : discipline === "running" ? "Bieg" : sport;
}

export function duration(seconds: number) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 3600)}:${String(Math.floor(whole / 60) % 60).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

export function pace(seconds: number) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
