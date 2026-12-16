import { GetItemCommand, QueryCommand } from "@aws-sdk/client-dynamodb";
import type { DynamoDBClient } from "@aws-sdk/client-dynamodb";

export interface ResolverDependencies {
  get: (command: GetItemCommand) => Promise<{ Item?: Record<string, any> }>;
  query: (command: QueryCommand) => Promise<{ Items?: Record<string, any>[] }>;
}

export async function resolveUserIdFromAccount(
  deps: ResolverDependencies,
  tableName: string,
  provider: string,
  providerAccountId: string,
): Promise<string | null> {
  const indexKey = `ACCOUNT#${provider}#${providerAccountId}`;

  const response = await deps.query(
    new QueryCommand({
      TableName: tableName,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk",
      ExpressionAttributeValues: { ":pk": { S: indexKey } },
      ConsistentRead: false,
      Limit: 1,
    }),
  );

  if (!response.Items?.length) return null;
  const userId = response.Items[0]?.GSI1SK?.S;
  if (!userId || !userId.startsWith("USER#")) return null;
  return userId.replace("USER#", "");
}
