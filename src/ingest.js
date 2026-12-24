import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { getIndexInfo, getPineconeNamespace } from "./pinecone.js";
import { removeDocumentRecord, upsertDocumentRecord } from "./registry.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, "..");
export const SAMPLE_PDF_NAME = "nova byte technology.pdf";
export const SAMPLE_PDF_PATH = path.join(PROJECT_ROOT, "data", SAMPLE_PDF_NAME);

// Pinecone integrated inference enforces a maximum of 96 records per upsertRecords request.
export const UPSERT_BATCH_SIZE = 96;

export function makeDocId(filename) {
  const base = path.basename(filename, path.extname(filename));
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const hash = crypto
    .createHash("sha1")
    .update(filename.toLowerCase())
    .digest("hex")
    .slice(0, 8);
  return `${slug || "document"}-${hash}`;
}

export async function deleteVectorsByDocId(docId) {
  const ns = getPineconeNamespace();
  const info = await getIndexInfo();
  try {
    if (info.mode === "documents") {
      await ns.documents.delete({ filter: { doc_id: { $eq: docId } } });
    } else {
      await ns.deleteMany({ filter: { doc_id: { $eq: docId } } });
    }
    return { deletedInPinecone: true };
  } catch (err) {
    // Ignore "not found" errors when deleting from a namespace that has no records yet.
    const msg = String(err?.message || "");
    if (err?.status === 404 || /not found|404|namespace/i.test(msg)) {
      return { deletedInPinecone: false };
    }
    throw err;
  }
}

export async function ingestPdf({
  filePath,
  originalName,
  fileSize,
  chunkSize = 500,
  chunkOverlap = 100,
}) {
  const startedAt = Date.now();
  const resolvedPath = path.resolve(filePath);
  const displayName = path.basename(originalName || resolvedPath);
  const docId = makeDocId(displayName);

  const stats =
    typeof fileSize === "number" ? { size: fileSize } : await fs.stat(resolvedPath);

  // 1. Load the PDF pages
  const loader = new PDFLoader(resolvedPath);
  const docs = await loader.load();

  if (!docs.length) {
    const err = new Error(
      "No extractable text was found in this PDF. It appears to be empty or a scanned/image-only PDF — please upload a text-based PDF or run OCR on it first."
    );
    err.status = 422;
    throw err;
  }

  // 2. Split pages into overlapping chunks while preserving page metadata
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize,
    chunkOverlap,
  });
  const chunks = await splitter.splitDocuments(docs);

  const uploadedAt = new Date().toISOString();
  const records = chunks
    .map((chunk, index) => {
      const text = (chunk.pageContent || "").trim();
      if (!text) return null;
      const pageNum = Number(chunk.metadata?.loc?.pageNumber);
      return {
        id: `${docId}-c${index}`,
        chunk_text: text,
        source: displayName,
        doc_id: docId,
        page: Number.isFinite(pageNum) && pageNum > 0 ? pageNum : 1,
        chunk_index: index,
        uploaded_at: uploadedAt,
      };
    })
    .filter(Boolean);

  if (!records.length) {
    const err = new Error(
      "No readable text chunks were extracted. If this is a scanned PDF, run OCR first."
    );
    err.status = 422;
    throw err;
  }

  // 3. Detect Pinecone index mode (Documents API vs legacy Records API)
  const ns = getPineconeNamespace();
  const info = await getIndexInfo();

  // Remove stale chunks if this document was previously ingested
  try {
    await deleteVectorsByDocId(docId);
  } catch {
    // Non-fatal on fresh indexes that may reject metadata deletion before first write
  }

  // 4. Upsert in batches of 96
  let batchCount = 0;
  if (info.mode === "documents") {
    const documents = records.map((rec) => {
      const doc = {
        _id: rec.id,
        [info.textField]: rec.chunk_text,
        source: rec.source,
        doc_id: rec.doc_id,
        page: rec.page,
        chunk_index: rec.chunk_index,
        uploaded_at: rec.uploaded_at,
      };
      if (info.hasTitleField) {
        doc.title = rec.source;
      }
      return doc;
    });

    for (let i = 0; i < documents.length; i += UPSERT_BATCH_SIZE) {
      const batch = documents.slice(i, i + UPSERT_BATCH_SIZE);
      await ns.documents.upsert({ documents: batch });
      batchCount += 1;
    }
  } else {
    for (let i = 0; i < records.length; i += UPSERT_BATCH_SIZE) {
      const batch = records.slice(i, i + UPSERT_BATCH_SIZE);
      await ns.upsertRecords({ records: batch });
      batchCount += 1;
    }
  }

  const durationMs = Date.now() - startedAt;
  const record = await upsertDocumentRecord({
    docId,
    filename: displayName,
    fileSize: stats.size,
    pages: docs.length,
    chunks: records.length,
    chunkSize,
    chunkOverlap,
    batches: batchCount,
    uploadedAt,
    isSample: resolvedPath === path.resolve(SAMPLE_PDF_PATH),
  });

  return { ...record, durationMs };
}

export async function deleteDocument(docId) {
  if (!docId || typeof docId !== "string") {
    throw new Error("A valid docId is required.");
  }
  const pineconeResult = await deleteVectorsByDocId(docId);
  const removed = await removeDocumentRecord(docId);
  return { docId, removed, ...pineconeResult };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const cliArg = process.argv[2];
  const targetPath = cliArg
    ? path.resolve(process.cwd(), cliArg)
    : SAMPLE_PDF_PATH;

  try {
    console.log(`Ingesting "${targetPath}"...`);
    const result = await ingestPdf({
      filePath: targetPath,
      originalName: path.basename(targetPath),
    });
    console.log(
      `Ingested "${result.filename}" (${result.pages} pages, ${result.chunks} chunks, ${result.batches} batch(es)) in ${result.durationMs} ms.`
    );
  } catch (err) {
    console.error("Ingestion failed:", err.message);
    process.exit(1);
  }
}
