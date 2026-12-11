import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";

const calls = [];
let qdrantCreated = false;
let stored;
const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const body = [];
    for await (const chunk of req) body.push(chunk);
    calls.push({ method: req.method, path, headers: req.headers });
    const json = value => res.setHeader("Content-Type", "application/json").end(JSON.stringify(value));
    if (path === "/") return json({ version: "1.20.3" });
    if (path === "/collections") return json({ result: { collections: qdrantCreated ? [{ name: collection }] : [] } });
    if (path === "/collections/" + collection && req.method === "PUT") {
        qdrantCreated = true;
        return json({ result: true });
    }
    if (path === "/collections/" + collection) return json({ result: {} });
    if (path.endsWith("/points") && req.method === "PUT") return json({ result: { status: "completed" } });
    if (path.endsWith("/points/query")) return json({ result: { points: [{ id: 1, score: 1, payload: { content: "retrieved fixture", metadata: {} } }] } });
    if (path === "/fixture-bucket/fixture.pdf" && req.method === "PUT") {
        stored = Buffer.concat(body);
        return res.end();
    }
    if (path === "/fixture-bucket/fixture.pdf" && req.method === "GET") return res.end(stored);
    res.writeHead(404).end();
}).listen(0, "127.0.0.1");
await once(server, "listening");
const endpoint = "http://127.0.0.1:" + server.address().port;
const collection = "orqelys-staging-pdf-test-conversation";
Object.assign(process.env, {
    AWS_ENDPOINT_URL_S3: endpoint,
    GOOGLE_API_KEY: "fixture",
    QDRANT_URL: endpoint,
    QDRANT_API_KEY: "fixture",
    QDRANT_COLLECTION_PREFIX: "orqelys-staging",
});
try {
    // Import before assigning AWS credentials, as can happen with native local startup.
    const { uploadToS3 } = await import("../utils/uploadToS3.js");
    const { getFromS3 } = await import("../utils/getFromS3.js");
    Object.assign(process.env, {
        AWS_REGION: "ap-southeast-2", AWS_ACCESS_KEY_ID: "fixture-id", AWS_SECRET_KEY: "fixture-secret",
        AWS_SESSION_TOKEN: "fixture-token", AWS_BUCKET_NAME: "fixture-bucket",
    });
    const expected = Buffer.from("%PDF-1.4 fixture");
    await uploadToS3("fixture.pdf", expected, "application/pdf");
    const upload = calls.find(call => call.method === "PUT");
    assert.match(upload.headers.authorization, /\/ap-southeast-2\/s3\//);
    assert.equal(upload.headers["x-amz-security-token"], "fixture-token");
    assert.equal(upload.headers["x-amz-acl"], undefined);
    const url = await getFromS3("fixture.pdf", 600);
    assert.equal(new URL(url).searchParams.get("X-Amz-Security-Token"), "fixture-token");
    assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), expected);

    const { embeddings } = await import("../config/embeddings.js");
    embeddings.embedDocuments = async docs => docs.map(() => [1, 0]);
    embeddings.embedQuery = async () => [1, 0];
    const { getCollectionName, vectorStore, getExistingVectorStore, collectionExists } = await import("../config/vectorDb.js");
    assert.equal(getCollectionName("test", "conversation"), collection);
    const warnings = [];
    const warn = console.warn;
    try {
        console.warn = message => warnings.push(String(message));
        await vectorStore([{ pageContent: "fixture", metadata: {} }], collection);
        assert.equal(await collectionExists(collection), true);
        const store = await getExistingVectorStore(collection);
        assert.equal((await store.similaritySearch("query", 1))[0].pageContent, "retrieved fixture");
    } finally {
        console.warn = warn;
    }
    assert.ok(calls.some(call => call.path === "/" && call.headers["user-agent"] === "qdrant-js/1.20.0"));
    assert.doesNotMatch(warnings.join("\n"), /incompatible|Failed to obtain server version/);
    console.log("AWS SDK signed upload/download and Qdrant 1.20 client RAG HTTP fixture passed.");
} finally {
    server.closeAllConnections();
    server.close();
}
