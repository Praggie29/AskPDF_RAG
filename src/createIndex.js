import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPineconeClient, EMBED_MODEL } from "./pinecone.js";

export async function createPineconeIndex() {
  const indexName = process.env.PINECONE_INDEX?.trim();
  if (!indexName) {
    throw new Error("PINECONE_INDEX is not set in the environment.");
  }

  const pc = getPineconeClient();

  await pc.createIndexForModel({
    name: indexName,
    cloud: process.env.PINECONE_CLOUD?.trim() || "aws",
    region: process.env.PINECONE_REGION?.trim() || "us-east-1",
    embed: {
      model: EMBED_MODEL,
      fieldMap: { text: "chunk_text" },
    },
    waitUntilReady: true,
    suppressConflicts: true,
  });

  return indexName;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  try {
    const indexName = await createPineconeIndex();
    console.log(`Pinecone index "${indexName}" is ready (model: ${EMBED_MODEL}).`);
  } catch (err) {
    console.error("Failed to create index:", err.message);
    process.exit(1);
  }
}
