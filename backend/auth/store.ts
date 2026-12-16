import {
  GetItemCommand,
  TransactWriteItemsCommand,
  QueryCommand,
  type GetItemCommandOutput,
  type QueryCommandOutput,
} from "@aws-sdk/client-dynamodb";
import { EncryptCommand } from "@aws-sdk/client-kms";
import { z } from "zod";
import type { Provider } from "../providers/policy";

interface ProviderConnection {
  provider: Provider;
  athleteId: string;
  name: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scopes: string[];
}

interface UserAccount {
  userId: string;
  email: string;
  passwordHash?: string;
  name: string;
}

type Dependencies = {
  encrypt: (
    command: EncryptCommand,
  ) => Promise<{ CiphertextBlob?: Uint8Array }>;
  transact: (command: TransactWriteItemsCommand) => Promise<unknown>;
  get: (command: GetItemCommand) => Promise<Pick<GetItemCommandOutput, "Item">>;
  query: (command: QueryCommand) => Promise<Pick<QueryCommandOutput, "Items">>;
};

export function createAuthStore(
  dependencies: Dependencies,
  tableName: string,
  kmsKeyArn: string,
) {
  return {
    async resolveOrCreateUser(account: {
      provider: string;
      providerAccountId: string;
      email: string;
      name: string;
    }): Promise<string> {
      const indexKey = `ACCOUNT#${account.provider}#${account.providerAccountId}`;
      
      let response = await dependencies.query(
        new QueryCommand({
          TableName: tableName,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :pk",
          ExpressionAttributeValues: { ":pk": { S: indexKey } },
          ConsistentRead: false,
          Limit: 1,
        }),
      );
      
      if (response.Items?.length) {
        const userId = response.Items[0]?.GSI1SK?.S;
        if (userId?.startsWith("USER#")) {
          return userId.replace("USER#", "");
        }
      }

      const userId = await this.generateUserId();
      const now = new Date().toISOString();
      
      await dependencies.transact(
        new TransactWriteItemsCommand({
          TransactItems: [
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: { S: `USER#${userId}` },
                  SK: { S: "METADATA" },
                  GSI1PK: { S: indexKey },
                  GSI1SK: { S: `USER#${userId}` },
                  entityType: { S: "USER_ACCOUNT" },
                  email: { S: account.email },
                  name: { S: account.name },
                  provider: { S: account.provider },
                  createdAt: { S: now },
                  updatedAt: { S: now },
                },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: { S: `USER#${userId}` },
                  SK: { S: "PROFILE" },
                  entityType: { S: "USER_PROFILE" },
                  name: { S: account.name },
                  createdAt: { S: now },
                  updatedAt: { S: now },
                },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
          ],
        }),
      );
      
      return userId;
    },

    async findUserByEmail(email: string): Promise<UserAccount | null> {
      const emailIndex = `EMAIL#${email.toLowerCase()}`;
      
      const response = await dependencies.query(
        new QueryCommand({
          TableName: tableName,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :pk",
          ExpressionAttributeValues: { ":pk": { S: emailIndex } },
          ConsistentRead: false,
          Limit: 1,
        }),
      );
      
      if (!response.Items?.length) return null;
      
      const item = response.Items[0];
      if (!item) return null;
      
      const userId = item.PK?.S?.replace("USER#", "");
      
      if (!userId) return null;
      
      const userResponse = await dependencies.get(
        new GetItemCommand({
          TableName: tableName,
          Key: {
            PK: { S: `USER#${userId}` },
            SK: { S: "METADATA" },
          },
        }),
      );
      
      const metadata = userResponse.Item;
      if (!metadata) return null;
      
      return {
        userId,
        email: metadata.email?.S || email,
        passwordHash: metadata.passwordHash?.S,
        name: metadata.name?.S || "Zawodnik",
      };
    },

    async createCredentialsUser(email: string, passwordHash: string, name: string): Promise<string> {
      const userId = await this.generateUserId();
      const now = new Date().toISOString();
      const emailIndex = `EMAIL#${email.toLowerCase()}`;
      
      await dependencies.transact(
        new TransactWriteItemsCommand({
          TransactItems: [
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: { S: `USER#${userId}` },
                  SK: { S: "METADATA" },
                  GSI1PK: { S: emailIndex },
                  GSI1SK: { S: `USER#${userId}` },
                  entityType: { S: "USER_ACCOUNT" },
                  email: { S: email },
                  name: { S: name },
                  passwordHash: { S: passwordHash },
                  provider: { S: "credentials" },
                  createdAt: { S: now },
                  updatedAt: { S: now },
                },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: { S: `USER#${userId}` },
                  SK: { S: "PROFILE" },
                  entityType: { S: "USER_PROFILE" },
                  name: { S: name },
                  createdAt: { S: now },
                  updatedAt: { S: now },
                },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
          ],
        }),
      );
      
      return userId;
    },

    async saveConnection(userId: string, connection: ProviderConnection): Promise<void> {
      const provider = connection.provider;
      const encrypted = await dependencies.encrypt(
        new EncryptCommand({
          KeyId: kmsKeyArn,
          EncryptionContext: { userId, provider },
          Plaintext: Buffer.from(
            JSON.stringify({
              accessToken: connection.accessToken,
              refreshToken: connection.refreshToken,
            }),
          ),
        }),
      );
      
      if (!encrypted.CiphertextBlob?.length)
        throw new Error("Credential encryption unavailable");
      
      const now = new Date().toISOString();
      const accountIndex = `ACCOUNT#${provider}#${connection.athleteId}`;
      
      await dependencies.transact(
        new TransactWriteItemsCommand({
          TransactItems: [
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: { S: `USER#${userId}` },
                  SK: { S: `CONNECTION#${provider.toUpperCase()}` },
                  GSI1PK: { S: accountIndex },
                  GSI1SK: { S: `USER#${userId}` },
                  entityType: { S: "PROVIDER_CONNECTION" },
                  provider: { S: provider },
                  athleteId: { S: connection.athleteId },
                  name: { S: connection.name },
                  status: { S: "ACTIVE" },
                  ...(connection.scopes.length
                    ? { scopes: { SS: connection.scopes } }
                    : {}),
                  expiresAt: { N: String(connection.expiresAt) },
                  authorizedAt: { S: now },
                  encryptedTokens: {
                    S: Buffer.from(encrypted.CiphertextBlob).toString("base64"),
                  },
                  encryptionVersion: { N: "1" },
                },
              },
            },
          ],
        }),
      );
    },

    async connection(userId: string, provider: Provider = "strava") {
      const response = await dependencies.get(
        new GetItemCommand({
          TableName: tableName,
          Key: {
            PK: { S: `USER#${userId}` },
            SK: { S: `CONNECTION#${provider.toUpperCase()}` },
          },
          ConsistentRead: true,
          ProjectionExpression:
            "athleteId, #name, #status, scopes, expiresAt, authorizedAt",
          ExpressionAttributeNames: { "#name": "name", "#status": "status" },
        }),
      );
      const item = response.Item;
      if (!item) return null;
      return {
        provider,
        athleteId: item.athleteId?.S ?? "",
        name: item.name?.S ?? "Zawodnik",
        active: item.status?.S === "ACTIVE",
        scopes: item.scopes?.SS ?? [],
        expiresAt: Number(item.expiresAt?.N ?? 0),
        authorizedAt: item.authorizedAt?.S ?? "",
      };
    },

    async deleteConnection(userId: string, provider: Provider): Promise<void> {
      const response = await dependencies.get(
        new GetItemCommand({
          TableName: tableName,
          Key: {
            PK: { S: `USER#${userId}` },
            SK: { S: `CONNECTION#${provider.toUpperCase()}` },
          },
          ProjectionExpression: "athleteId",
        }),
      );
      
      const athleteId = response.Item?.athleteId?.S;
      if (!athleteId) return;
      
      const accountIndex = `ACCOUNT#${provider}#${athleteId}`;
      
      await dependencies.transact(
        new TransactWriteItemsCommand({
          TransactItems: [
            {
              Delete: {
                TableName: tableName,
                Key: {
                  PK: { S: `USER#${userId}` },
                  SK: { S: `CONNECTION#${provider.toUpperCase()}` },
                },
              },
            },
          ],
        }),
      );
    },

    async profileName(userId: string) {
      const response = await dependencies.get(
        new GetItemCommand({
          TableName: tableName,
          Key: { PK: { S: `USER#${userId}` }, SK: { S: "PROFILE" } },
          ConsistentRead: true,
          ProjectionExpression: "#name",
          ExpressionAttributeNames: { "#name": "name" },
        }),
      );
      return response.Item?.name?.S ?? "Zawodnik";
    },

    async generateUserId(): Promise<string> {
      return `user_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    },
  };
}
