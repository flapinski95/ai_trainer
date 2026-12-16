import assert from "node:assert/strict";
import { test } from "node:test";
import type { TransactWriteItemsCommand } from "@aws-sdk/client-dynamodb";
import { createAuthStore } from "./store";
import { parseStravaAuthorization } from "./strava-account";

const account = parseStravaAuthorization(
  {
    provider: "strava",
    providerAccountId: "123",
    access_token: "secret-access",
    refresh_token: "secret-refresh",
    expires_at: 4102444800,
    scope: "activity:read",
  },
  { id: 123, firstname: "Test", lastname: "Athlete" },
);

test("old connect method is removed - use saveConnection instead", async () => {
  const store = createAuthStore(
    {
      encrypt: async () => ({ CiphertextBlob: Buffer.from("test") }),
      transact: async () => {},
      get: async () => ({}),
      query: async () => ({ Items: undefined }),
    },
    "test-table",
    "test-key",
  );
  assert.ok(!("connect" in store), "connect method should not exist");
  assert.ok("saveConnection" in store, "saveConnection should exist");
});

test("connection summaries never read or return OAuth credentials", async () => {
  const store = createAuthStore(
    {
      encrypt: async () => assert.fail("Summary must not encrypt or decrypt"),
      transact: async () => assert.fail("Summary must not write"),
      get: async (command) => {
        assert.equal(command.input.ConsistentRead, true);
        assert.equal(
          command.input.ProjectionExpression?.includes("encryptedTokens"),
          false,
        );
        return {
          Item: {
            athleteId: { S: "123" },
            name: { S: "Test Athlete" },
            status: { S: "ACTIVE" },
            scopes: { SS: ["activity:read"] },
            encryptedTokens: { S: "must-never-leak" },
          },
        };
      },
      query: async () => ({ Items: undefined }),
    },
    "test-table",
    "test-key",
  );
  const result = await store.connection("strava-123");
  assert.equal(result?.active, true);
  assert.equal(JSON.stringify(result).includes("must-never-leak"), false);
});
