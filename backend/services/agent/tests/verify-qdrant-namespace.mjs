import assert from "node:assert/strict";

process.env.GOOGLE_API_KEY = "fixture";
const { getCollectionName } = await import("../config/vectorDb.js");

for (const [prefix, expected] of [
  [undefined, "pdf-user-a-conversation-a"],
  ["", "pdf-user-a-conversation-a"],
  ["orqelys-staging", "orqelys-staging-pdf-user-a-conversation-a"],
]) {
  if (prefix === undefined) delete process.env.QDRANT_COLLECTION_PREFIX;
  else process.env.QDRANT_COLLECTION_PREFIX = prefix;

  assert.equal(getCollectionName("user-a", "conversation-a"), expected);
  assert.notEqual(getCollectionName("user-b", "conversation-a"), expected);
  assert.notEqual(getCollectionName("user-a", "conversation-b"), expected);
}
assert.throws(() => getCollectionName("", "conversation-a"), /Missing user or conversation ID/);
assert.throws(() => getCollectionName("user-a", ""), /Missing user or conversation ID/);
console.log("Qdrant legacy and staging names, user isolation, and conversation isolation passed.");
