import { z } from "zod";

export const chatContextSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("activity"), id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), provider: z.enum(["strava", "garmin"]).optional() }),
  z.object({ kind: z.literal("recovery"), date: z.string().date().optional() }),
]);

export type ChatContext = z.infer<typeof chatContextSchema>;
export type ChatContextView = ChatContext & { title?: string; startedAt?: string };
