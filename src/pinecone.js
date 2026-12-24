import dotenv from "dotenv";
dotenv.config();
import { Pinecone } from "@pinecone-database/pinecone";

export const DEFAULT_NAMESPACE = "novabyte-policy";
export const namespace = process.env.PINECONE_NAMESPACE?.trim() || DEFAULT_NAMESPACE;
export const EMBED_MODEL = "multilingual-e5-large";
export const RERANK_MODEL = "bge-reranker-v2-m3";

let cachedClient = null;
let cachedIndex = null;
let cachedIndexInfo = null;

export function getEnvStatus() {
  return {
    pineconeApiKey: Boolean(process.env.PINECONE_API_KEY?.trim()),
    pineconeIndex: Boolean(process.env.PINECONE_INDEX?.trim()),
    groqApiKey: Boolean(process.env.GROQ_API_KEY?.trim()),
    indexName: process.env.PINECONE_INDEX?.trim() || null,
    namespace,
    embedModel: cachedIndexInfo?.embedModel || EMBED_MODEL,
    rerankModel: RERANK_MODEL,
    indexMode: cachedIndexInfo?.mode || null,
  };
}

export function getPineconeClient() {
  const apiKey = process.env.PINECONE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("PINECONE_API_KEY is not set in the environment.");
  }
  if (!cachedClient) {
    cachedClient = new Pinecone({ apiKey });
  }
  return cachedClient;
}

export function getPineconeIndex() {
  const indexName = process.env.PINECONE_INDEX?.trim();
  if (!indexName) {
    throw new Error("PINECONE_INDEX is not set in the environment.");
  }
  if (!cachedIndex) {
    const pc = getPineconeClient();
    cachedIndex = pc.index({ name: indexName });
  }
  return cachedIndex;
}

export function getPineconeNamespace(ns = namespace) {
  return getPineconeIndex().namespace(ns);
}

/**
 * Inspects the Pinecone index once to determine whether it uses the new
 * schema-based Documents API (`index.documents.*`) or the legacy Records API
 * (`index.upsertRecords` / `index.searchRecords`).
 */
export async function getIndexInfo() {
  if (cachedIndexInfo) return cachedIndexInfo;

  const indexName = process.env.PINECONE_INDEX?.trim();
  if (!indexName) {
    throw new Error("PINECONE_INDEX is not set in the environment.");
  }

  const pc = getPineconeClient();
  const desc = await pc.describeIndex(indexName);
  const fields = desc?.schema?.fields;

  if (fields && typeof fields === "object" && Object.keys(fields).length > 0) {
    const entries = Object.entries(fields);
    const embedEntry =
      entries.find(([, cfg]) => cfg?.embed) ||
      entries.find(([key]) => key === "chunk_text") ||
      entries.find(([, cfg]) => cfg?.type === "string");

    const textField = embedEntry ? embedEntry[0] : "chunk_text";
    const textCfg = embedEntry ? embedEntry[1] : {};

    cachedIndexInfo = {
      name: indexName,
      mode: "documents",
      textField,
      hasTitleField: Boolean(fields.title && fields.title.type === "string"),
      hasFullText: Boolean(textCfg?.fullTextSearch),
      hasEmbed: Boolean(textCfg?.embed),
      embedModel: textCfg?.embed?.model || EMBED_MODEL,
      fields: Object.keys(fields),
    };
  } else {
    cachedIndexInfo = {
      name: indexName,
      mode: "records",
      textField: "chunk_text",
      hasTitleField: false,
      hasFullText: false,
      hasEmbed: true,
      embedModel: desc?.embed?.model || EMBED_MODEL,
      fields: ["chunk_text"],
    };
  }

  return cachedIndexInfo;
}
