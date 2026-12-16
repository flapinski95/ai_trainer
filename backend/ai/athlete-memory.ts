import { randomUUID } from "node:crypto";
import { ConditionalCheckFailedException, GetItemCommand, UpdateItemCommand, type AttributeValue } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { z } from "zod";

const benchmarkSchema = z.object({
  segment_id: z.string().min(1).max(80),
  elapsed_seconds: z.number().positive(),
  achieved_at: z.string().datetime(),
  average_power: z.number().nonnegative().optional(),
  average_hr: z.number().nonnegative().optional(),
});

export const derivedMetricsSchema = z.object({
  max_hr_90d: z.number().positive().optional(),
  peak_np_90d: z.number().positive().optional(),
  key_segments_benchmarks: z.array(benchmarkSchema).max(5).optional(),
});

const injuryStatusSchema = z.enum(["active", "resolved", "monitoring"]);
const injuryEntrySchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().min(1).max(300),
  reportedAt: z.string().datetime(),
  status: injuryStatusSchema,
});

const goalEntrySchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().min(1).max(300),
  targetDate: z.string().date().optional(),
  priority: z.enum(["primary", "secondary"]).optional(),
});

const equipmentEntrySchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  type: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(300),
  acquiredDate: z.string().date().optional(),
});

const constraintEntrySchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().min(1).max(300),
  affectsWeekdays: z.array(z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])).optional(),
});

const physiologicalAnchorSchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  metric: z.string().trim().min(1).max(100),
  value: z.number().optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  source: z.enum(["inferred_from_workouts", "user_stated", "configured"]).optional(),
});

const injuriesAndHealthSchema = z.array(injuryEntrySchema).max(8);
const goalsAndEventsSchema = z.array(goalEntrySchema).max(8);
const equipmentAndSetupSchema = z.array(equipmentEntrySchema).max(8);
const trainingConstraintsSchema = z.array(constraintEntrySchema).max(5);
const physiologicalAnchorsSchema = z.array(physiologicalAnchorSchema).max(8);

export const athleteMemoryStructuredSchema = z.object({
  injuriesAndHealth: injuriesAndHealthSchema.optional(),
  goalsAndEvents: goalsAndEventsSchema.optional(),
  equipmentAndSetup: equipmentAndSetupSchema.optional(),
  trainingConstraints: trainingConstraintsSchema.optional(),
  physiologicalAnchors: physiologicalAnchorsSchema.optional(),
});

export const athleteMemoryExtractionSchema = z.object({
  hasRelevantUpdate: z.boolean(),
  injuriesAndHealth: injuriesAndHealthSchema,
  goalsAndEvents: goalsAndEventsSchema,
  equipmentAndSetup: equipmentAndSetupSchema,
  trainingConstraints: trainingConstraintsSchema,
  physiologicalAnchors: physiologicalAnchorsSchema,
  focus_goal: z.string().trim().min(1).max(160).nullable(),
  preferred_tone: z.string().trim().min(1).max(80).nullable(),
  coaching_notes: z.array(z.string().trim().min(1).max(200)).max(5),
});

export const athleteMemorySchema = z.object({
  focus_goal: z.string().trim().min(1).max(160).optional(),
  preferred_tone: z.string().trim().min(1).max(80).optional(),
  derived_metrics: derivedMetricsSchema.optional(),
  coaching_notes: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
});

export type AthleteMemory = z.infer<typeof athleteMemorySchema>;
export type AthleteMemoryStructured = z.infer<typeof athleteMemoryStructuredSchema>;
export type AthleteMemoryExtraction = z.infer<typeof athleteMemoryExtractionSchema>;
export type DerivedMetrics = z.infer<typeof derivedMetricsSchema>;

const durableMemoryKeywordPattern = /(?:^|[^\p{L}\p{N}])(?:training\p{L}*|workout\p{L}*|ride\p{L}*|run\p{L}*|cycling\p{L}*|running\p{L}*|power|watts?|heart[\s-]?rate|hrv|zone\p{L}*|interval\p{L}*|endurance|tempo|threshold|lthr|ftp|pace|cadence|recovery|rest\p{L}*|sleep\p{L}*|stress|fatigue|soreness|pain|injur\p{L}*|ache\p{L}*|illness|equipment|bike\p{L}*|shoe\p{L}*|trainer|pedal\p{L}*|race\p{L}*|event\p{L}*|goal\p{L}*|target\p{L}*|fit|fitting|training|trening\p{L}*|jazd\p{L}*|biegan\p{L}*|bieg\p{L}*|moc\p{L}*|wat\p{L}*|t[eę]tn\p{L}*|serc\p{L}*|stref\p{L}*|interwał\p{L}*|interwal\p{L}*|wytrzymał\p{L}*|wytrzymal\p{L}*|regenerac\p{L}*|odpoczyn\p{L}*|sen\p{L}*|zm[eę]czen\p{L}*|zmeczen\p{L}*|ból\p{L}*|bol\p{L}*|kontuz\p{L}*|uraz\p{L}*|chorob\p{L}*|sprz[eę]t\p{L}*|sprzet\p{L}*|rower\p{L}*|but\p{L}*|zawod\p{L}*|wyścig\p{L}*|wyscig\p{L}*|start\p{L}*|cel\p{L}*|maraton\p{L}*|odczuc\p{L}*|samopoczuc\p{L}*|czuj\p{L}*|czas\p{L}*|godzin\p{L}*|minut\p{L}*|tygod\p{L}*|week\p{L}*|hour\p{L}*|duration\p{L}*|ftp|lthr|hrv|z[1-7]|kolano|ścięgno|achilles|plecy|sen|zmęczenie|regeneracja|tydzień|godziny|strefy|próg|tętno|LTHR|żaden|trenażer|siodło|pomiar|mocy|buty)(?=$|[^\p{L}\p{N}])/iu;

export function shouldExtractMemory(userPrompt: string, _assistantResponse: string): boolean {
  const prompt = userPrompt.trim();
  return [...prompt].length >= 18 || durableMemoryKeywordPattern.test(prompt);
}

const memoryCategories = [
  "injuriesAndHealth",
  "goalsAndEvents",
  "equipmentAndSetup",
  "trainingConstraints",
  "physiologicalAnchors",
] as const;

export function mergeAthleteMemoryState(
  current: AthleteMemoryStructured,
  extraction: AthleteMemoryExtraction,
): AthleteMemoryStructured {
  const parsed = athleteMemoryExtractionSchema.parse(extraction);
  if (!parsed.hasRelevantUpdate) return athleteMemoryStructuredSchema.parse(current);

  const mergeCategory = <T extends { id?: string }>(
    currentEntries: T[] | undefined,
    newEntries: T[],
  ): T[] => {
    const entriesWithId = newEntries.filter((e) => e.id);
    const entriesWithoutId = newEntries.filter((e) => !e.id);
    
    if (entriesWithId.length === 0) {
      return entriesWithoutId;
    }

    const byId = new Map<string, T>();
    for (const entry of currentEntries ?? []) {
      if (entry.id) {
        byId.set(entry.id, entry);
      }
    }

    for (const entry of entriesWithId) {
      if (entry.id) {
        byId.set(entry.id, entry);
      }
    }

    return [...Array.from(byId.values()), ...entriesWithoutId];
  };

  return athleteMemoryStructuredSchema.parse({
    injuriesAndHealth: mergeCategory(current.injuriesAndHealth, parsed.injuriesAndHealth),
    goalsAndEvents: mergeCategory(current.goalsAndEvents, parsed.goalsAndEvents),
    equipmentAndSetup: mergeCategory(current.equipmentAndSetup, parsed.equipmentAndSetup),
    trainingConstraints: mergeCategory(current.trainingConstraints, parsed.trainingConstraints),
    physiologicalAnchors: mergeCategory(current.physiologicalAnchors, parsed.physiologicalAnchors),
  });
}

function escapeMemoryValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/[<>&]/g,
      (character) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[character]!);
  }
  if (Array.isArray(value)) return value.map(escapeMemoryValue);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, escapeMemoryValue(item)]));
  }
  return value;
}

export function athleteMemoryBlock(memory: AthleteMemory, structured: AthleteMemoryStructured = {}): string {
  const value = athleteMemorySchema.parse(memory);
  const structuredValue = athleteMemoryStructuredSchema.parse(structured);
  const combined: Record<string, unknown> = { ...value };
  for (const category of memoryCategories) {
    const entries = structuredValue[category];
    if (entries?.length) combined[category] = [...entries];
  }
  const serialize = () => `<athlete_memory>${JSON.stringify(escapeMemoryValue(combined))}</athlete_memory>`;
  const encoder = new TextEncoder();
  while (encoder.encode(serialize()).length > 2500) {
    const category = memoryCategories
      .filter((key) => Array.isArray(combined[key]) && (combined[key] as unknown[]).length > 0)
      .sort((left, right) => (combined[right] as unknown[]).length - (combined[left] as unknown[]).length)[0];
    if (category) {
      (combined[category] as unknown[]).shift();
      if (!(combined[category] as unknown[]).length) delete combined[category];
    } else if (value.coaching_notes?.length) value.coaching_notes.shift();
    else if (value.derived_metrics?.key_segments_benchmarks?.length) value.derived_metrics.key_segments_benchmarks.pop();
    else if (value.preferred_tone) delete value.preferred_tone;
    else if (value.focus_goal) value.focus_goal = value.focus_goal.slice(0, Math.floor(value.focus_goal.length / 2)) || undefined;
    else break;
    Object.assign(combined, value);
  }
  while (encoder.encode(serialize()).length > 1100 && memoryCategories.every((key) => !combined[key])) {
    if (value.coaching_notes?.length) value.coaching_notes.shift();
    else if (value.derived_metrics?.key_segments_benchmarks?.length) value.derived_metrics.key_segments_benchmarks.pop();
    else if (value.preferred_tone) delete value.preferred_tone;
    else if (value.focus_goal) value.focus_goal = value.focus_goal.slice(0, Math.floor(value.focus_goal.length / 2)) || undefined;
    else break;
  }
  return serialize();
}

type MemoryActivity = { timestamp: number; data: Record<string, unknown> };
type Dependencies = {
  get: (command: GetItemCommand) => Promise<{ Item?: Record<string, AttributeValue> }>;
  update: (command: UpdateItemCommand) => Promise<unknown>;
};

function positive(...values: unknown[]): number | undefined {
  return values.find((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function deriveAthleteMetrics(activities: readonly MemoryActivity[], now: number): DerivedMetrics {
  let maxHr: number | undefined;
  let peakNp: number | undefined;
  const benchmarks = new Map<string, z.infer<typeof benchmarkSchema>>();
  const cutoff = now - 90 * 24 * 60 * 60 * 1000;
  for (const { timestamp, data } of activities) {
    if (!Number.isFinite(timestamp) || timestamp < cutoff || timestamp > now) continue;
    const hr = positive(data.max_heartrate, data.maximumHeartRate, data.maxHeartRateInBeatsPerMinute);
    const np = positive(data.normalized_power, data.normalizedPower, data.normalizedPowerInWatts);
    if (hr !== undefined) maxHr = Math.max(maxHr ?? 0, hr);
    if (np !== undefined) peakNp = Math.max(peakNp ?? 0, np);
    const efforts = data.segment_efforts ?? data.segmentEfforts;
    if (!Array.isArray(efforts)) continue;
    for (const entry of efforts) {
      const effort = object(entry);
      const segment = object(effort.segment);
      const segmentId = segment.id ?? effort.segment_id ?? effort.segmentId;
      const elapsed = positive(effort.elapsed_time, effort.elapsedTimeInSeconds);
      if ((typeof segmentId !== "string" && typeof segmentId !== "number") || !elapsed) continue;
      const id = String(segmentId);
      if (!id || id.length > 80 || (benchmarks.get(id)?.elapsed_seconds ?? Infinity) <= elapsed) continue;
      benchmarks.set(id, {
        segment_id: id,
        elapsed_seconds: elapsed,
        achieved_at: new Date(timestamp).toISOString(),
        average_power: positive(effort.average_watts, effort.averagePowerInWatts),
        average_hr: positive(effort.average_heartrate, effort.averageHeartRateInBeatsPerMinute),
      });
    }
  }
  return derivedMetricsSchema.parse({
    ...(maxHr !== undefined ? { max_hr_90d: maxHr } : {}),
    ...(peakNp !== undefined ? { peak_np_90d: peakNp } : {}),
    key_segments_benchmarks: [...benchmarks.values()]
      .sort((left, right) => right.achieved_at.localeCompare(left.achieved_at) || left.segment_id.localeCompare(right.segment_id))
      .slice(0, 5),
  });
}

export function createAthleteMemoryStore(dependencies: Dependencies, tableName: string) {
  const key = (userId: string) => ({ PK: { S: `USER#${userId}` }, SK: { S: "ATHLETE_MEMORY" } });
  const structuredKey = (userId: string) => ({ PK: { S: `USER#${userId}` }, SK: { S: "ATHLETE_MEMORY_STRUCTURED" } });
  
  const readStructured = async (userId: string) => {
    const result = await dependencies.get(new GetItemCommand({
      TableName: tableName,
      Key: structuredKey(userId),
      ConsistentRead: true,
    }));
    const raw = result.Item ? unmarshall(result.Item) : {};
    return {
      memory: athleteMemoryStructuredSchema.parse(raw),
      revision: typeof raw.memoryRevision === "string" ? raw.memoryRevision : undefined,
    };
  };
  
  const read = async (userId: string) => {
    const result = await dependencies.get(new GetItemCommand({ TableName: tableName, Key: key(userId), ConsistentRead: true }));
    const raw = result.Item ? unmarshall(result.Item) : {};
    return { memory: athleteMemorySchema.parse(raw), revision: typeof raw.memoryRevision === "string" ? raw.memoryRevision : undefined };
  };
  return {
    async get(userId: string): Promise<AthleteMemory> {
      return (await read(userId)).memory;
    },
    async getStructured(userId: string): Promise<AthleteMemoryStructured> {
      return (await readStructured(userId)).memory;
    },
    async updateStructured(userId: string, memory: AthleteMemoryStructured) {
      const parsed = athleteMemoryStructuredSchema.parse(memory);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const { revision } = await readStructured(userId);
        const updates = ["#revision = :next", "memoryUpdatedAt = :now", "entityType = :type"];
        const names: Record<string, string> = { "#revision": "memoryRevision" };
        const values: Record<string, AttributeValue> = {
          ":next": { S: randomUUID() },
          ":now": { S: new Date().toISOString() },
          ":type": { S: "ATHLETE_MEMORY_STRUCTURED" },
        };
        if (revision) values[":revision"] = { S: revision };
        
        const categories = ["injuriesAndHealth", "goalsAndEvents", "equipmentAndSetup", "trainingConstraints", "physiologicalAnchors"] as const;
        for (const category of categories) {
          names[`#${category}`] = category;
          values[`:${category}`] = marshall({ value: parsed[category] ?? [] }).value!;
          updates.push(`#${category} = :${category}`);
        }
        
        try {
          await dependencies.update(new UpdateItemCommand({
            TableName: tableName,
            Key: structuredKey(userId),
            UpdateExpression: `SET ${updates.join(", ")}`,
            ConditionExpression: revision ? "#revision = :revision" : "attribute_not_exists(#revision)",
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values,
          }));
          return;
        } catch (error) {
          if (!(error instanceof ConditionalCheckFailedException) || attempt === 2) throw error;
        }
      }
    },
    async updateDerived(userId: string, metrics: DerivedMetrics) {
      await dependencies.update(new UpdateItemCommand({
        TableName: tableName, Key: key(userId),
        UpdateExpression: "SET derived_metrics = :metrics, derivedUpdatedAt = :now, entityType = :type",
        ExpressionAttributeValues: {
          ":metrics": marshall({ value: derivedMetricsSchema.parse(metrics) }, { removeUndefinedValues: true }).value!,
          ":now": { S: new Date().toISOString() }, ":type": { S: "ATHLETE_MEMORY" },
        },
      }));
    },
    async remember(userId: string, facts: Pick<AthleteMemory, "focus_goal" | "preferred_tone" | "coaching_notes">) {
      const parsed = athleteMemorySchema.omit({ derived_metrics: true }).parse(facts);
      if (!parsed.focus_goal && !parsed.preferred_tone && !parsed.coaching_notes?.length) return;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const { memory, revision } = await read(userId);
        const updates = ["#revision = :next", "memoryUpdatedAt = :now", "entityType = :type"];
        const names: Record<string, string> = { "#revision": "memoryRevision" };
        const values: Record<string, AttributeValue> = {
          ":next": { S: randomUUID() }, ":now": { S: new Date().toISOString() }, ":type": { S: "ATHLETE_MEMORY" },
        };
        if (revision) values[":revision"] = { S: revision };
        for (const field of ["focus_goal", "preferred_tone", "coaching_notes"] as const) {
          const value = field === "coaching_notes"
            ? parsed.coaching_notes?.length ? [...new Set([...(memory.coaching_notes ?? []), ...parsed.coaching_notes])].slice(-10) : undefined
            : parsed[field];
          if (value === undefined) continue;
          names[`#${field}`] = field;
          values[`:${field}`] = marshall({ value }).value!;
          updates.push(`#${field} = :${field}`);
        }
        try {
          await dependencies.update(new UpdateItemCommand({
            TableName: tableName, Key: key(userId), UpdateExpression: `SET ${updates.join(", ")}`,
            ConditionExpression: revision ? "#revision = :revision" : "attribute_not_exists(#revision)",
            ExpressionAttributeNames: names, ExpressionAttributeValues: values,
          }));
          return;
        } catch (error) {
          if (!(error instanceof ConditionalCheckFailedException) || attempt === 2) throw error;
        }
      }
    },
  };
}