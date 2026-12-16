import { calendarDateSchema } from "./daily-metrics";
import type { createDailyMetricReader } from "./daily-reader";
import { recoveryBaseline } from "./readiness";

type Dependencies = {
  session: () => Promise<{ userId: string } | null>;
  connection: (userId: string) => Promise<{ active: boolean; scopes: string[] } | null>;
  read: ReturnType<typeof createDailyMetricReader>;
  readImported?: ReturnType<typeof createDailyMetricReader>;
};
export function createDailyMetricEndpoint(dependencies: Dependencies) {
  return async (request: Request) => {
    const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "private, no-store", vary: "Cookie" } });
    try {
      const session = await dependencies.session();
      if (!session?.userId) return reply({ error: "Authentication required" }, 401);
      const parameters = new URL(request.url).searchParams;
      if ([...parameters.keys()].some((key) => key !== "date" && key !== "comparison") || parameters.getAll("date").length > 1 || parameters.getAll("comparison").length > 1) return reply({ error: "Invalid query" }, 400);
      const date = parameters.get("date");
      if (date !== null && !calendarDateSchema.safeParse(date).success) return reply({ error: "Invalid calendar date" }, 400);
      const comparison = parameters.get("comparison");
      if (comparison !== null && (comparison !== "1" || !date)) return reply({ error: "Invalid comparison query" }, 400);
      const connection = await dependencies.connection(session.userId);
      const canReadLive = connection?.active && connection.scopes.includes("HEALTH_EXPORT");
      const read = canReadLive ? dependencies.read : dependencies.readImported;
      if (!read) return reply({ error: "Garmin Health permission required" }, 403);
      const metric = await read(session.userId, date ?? undefined);
      if (!metric) return reply({ error: "No daily metric received" }, 404);
      if (comparison && date) {
        const dates = Array.from({ length: 7 }, (_, index) => {
          const day = new Date(`${date}T12:00:00Z`);
          day.setUTCDate(day.getUTCDate() - index - 1);
          return day.toISOString().slice(0, 10);
        });
        const history = await Promise.all(dates.map((day) => read(session.userId, day)));
        return reply({ baseline: recoveryBaseline(history.flatMap((day) => day ? [day.values] : [])) }, 200);
      }
      return reply(metric, 200);
    } catch (error) {
      console.error("garmin_daily_metric_read_failed", { type: error instanceof Error ? error.name : "UnknownError" });
      return reply({ error: "Daily metrics unavailable" }, 503);
    }
  };
}