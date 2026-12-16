import "server-only";
import { DynamoDBClient, GetItemCommand } from "@aws-sdk/client-dynamodb";
import type { ChatContext, ChatContextView } from "@/backend/chat/context";
import { authSettings } from "./server-config";

export async function describeChatContext(userId: string, context: ChatContext): Promise<ChatContextView> {
  if (context.kind === "recovery") return context;
  const settings = authSettings();
  if (!settings) return context;
  const client = new DynamoDBClient({ region: settings.AWS_REGION, maxAttempts: 1,
    requestHandler: { connectionTimeout: 1000, requestTimeout: 3000 } });
  const providers = context.provider ? [context.provider] : (["strava", "garmin"] as const);
  try {
    const results = await Promise.all(providers.map(async (provider) => {
      const { Item } = await client.send(new GetItemCommand({
        TableName: settings.DYNAMODB_TABLE_NAME,
        Key: { PK: { S: `USER#${userId}` }, SK: { S: `ACTIVITY#${provider.toUpperCase()}#${context.id}` } },
        ProjectionExpression: "#name, start_date, #status, entityType",
        ExpressionAttributeNames: { "#name": "name", "#status": "status" },
      }), { abortSignal: AbortSignal.timeout(3500) });
      if (Item?.status?.S !== "ACTIVE" || Item.entityType?.S !== "WORKOUT") return null;
      return { ...context, provider, title: Item.name?.S, startedAt: Item.start_date?.S };
    }));
    return results.find((result) => result !== null) ?? context;
  } catch (error) {
    console.warn("chat_context_metadata_unavailable", { type: error instanceof Error ? error.name : "UnknownError" });
    return context;
  }
}
