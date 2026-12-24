import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_PATH = path.resolve(__dirname, "..", "data", "documents.json");

async function readRegistry() {
  try {
    const raw = await fs.readFile(REGISTRY_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

async function writeRegistry(records) {
  await fs.mkdir(path.dirname(REGISTRY_PATH), { recursive: true });
  const tempPath = `${REGISTRY_PATH}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(records, null, 2), "utf8");
  await fs.rename(tempPath, REGISTRY_PATH);
}

export async function listDocuments() {
  const docs = await readRegistry();
  return docs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
}

export async function getDocumentRecord(docId) {
  const docs = await readRegistry();
  return docs.find((d) => d.docId === docId) || null;
}

export async function upsertDocumentRecord(doc) {
  const docs = await readRegistry();
  const next = docs.filter((d) => d.docId !== doc.docId);
  next.push(doc);
  await writeRegistry(next);
  return doc;
}

export async function removeDocumentRecord(docId) {
  const docs = await readRegistry();
  const existing = docs.find((d) => d.docId === docId) || null;
  if (!existing) return null;
  const next = docs.filter((d) => d.docId !== docId);
  await writeRegistry(next);
  return existing;
}
