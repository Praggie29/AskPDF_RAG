import dotenv from "dotenv";
dotenv.config();
import express from "express";
import multer from "multer";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getEnvStatus } from "./src/pinecone.js";
import { MODEL_NAME } from "./src/llm.js";
import { listDocuments } from "./src/registry.js";
import {
  deleteDocument,
  ingestPdf,
  SAMPLE_PDF_NAME,
  SAMPLE_PDF_PATH,
} from "./src/ingest.js";
import { askRag, streamRag } from "./src/rag.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const PORT = Number(process.env.PORT) || 3000;

await fs.mkdir(UPLOAD_DIR, { recursive: true });

const upload = multer({
  dest: UPLOAD_DIR,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB max PDF
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isPdf = file.mimetype === "application/pdf" || ext === ".pdf";
    if (!isPdf) {
      const err = new Error("Only PDF files (.pdf) are supported.");
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(express.static(PUBLIC_DIR));

app.get("/api/health", async (_req, res) => {
  const env = getEnvStatus();
  let sampleExists = false;
  try {
    await fs.access(SAMPLE_PDF_PATH);
    sampleExists = true;
  } catch {
    sampleExists = false;
  }

  const ready = env.pineconeApiKey && env.pineconeIndex && env.groqApiKey;
  res.json({
    status: ready ? "ready" : "missing_env",
    model: MODEL_NAME,
    indexName: env.indexName,
    namespace: env.namespace,
    embedModel: env.embedModel,
    rerankModel: env.rerankModel,
    env: {
      groqApiKey: env.groqApiKey,
      pineconeApiKey: env.pineconeApiKey,
      pineconeIndex: env.pineconeIndex,
    },
    samplePdf: sampleExists ? SAMPLE_PDF_NAME : null,
  });
});

app.get("/api/documents", async (_req, res, next) => {
  try {
    const documents = await listDocuments();
    res.json({ documents });
  } catch (err) {
    next(err);
  }
});

app.post("/api/ingest", upload.single("file"), async (req, res, next) => {
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: "Please attach a PDF file under the 'file' field." });
  }

  try {
    const chunkSize = Math.min(Math.max(Number(req.body?.chunkSize) || 500, 150), 2000);
    const chunkOverlap = Math.min(
      Math.max(Number(req.body?.chunkOverlap) || 100, 0),
      Math.floor(chunkSize / 2)
    );

    const document = await ingestPdf({
      filePath: file.path,
      originalName: file.originalname,
      fileSize: file.size,
      chunkSize,
      chunkOverlap,
    });

    res.status(201).json({ document });
  } catch (err) {
    next(err);
  } finally {
    await fs.unlink(file.path).catch(() => {});
  }
});

app.post("/api/ingest/sample", async (_req, res, next) => {
  try {
    await fs.access(SAMPLE_PDF_PATH);
    const document = await ingestPdf({
      filePath: SAMPLE_PDF_PATH,
      originalName: SAMPLE_PDF_NAME,
    });
    res.status(201).json({ document });
  } catch (err) {
    if (err.code === "ENOENT") {
      return res.status(404).json({ error: `Sample PDF "${SAMPLE_PDF_NAME}" not found.` });
    }
    next(err);
  }
});

app.delete("/api/documents/:docId", async (req, res, next) => {
  try {
    const { docId } = req.params;
    const result = await deleteDocument(docId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/ask", async (req, res, next) => {
  try {
    const { question, topK, docId, useRerank, minScore, useMemory, history } =
      req.body || {};
    if (!question || typeof question !== "string" || !question.trim()) {
      return res.status(400).json({ error: "Please provide a non-empty question." });
    }

    const result = await askRag({
      question: question.trim(),
      topK,
      docId: docId || null,
      useRerank: useRerank !== false,
      minScore,
      useMemory: useMemory !== false,
      history,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/ask/stream", async (req, res) => {
  const { question, topK, docId, useRerank, minScore, useMemory, history } =
    req.body || {};
  if (!question || typeof question !== "string" || !question.trim()) {
    return res.status(400).json({ error: "Please provide a non-empty question." });
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  const sendEvent = (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await streamRag(
      {
        question: question.trim(),
        topK,
        docId: docId || null,
        useRerank: useRerank !== false,
        minScore,
        useMemory: useMemory !== false,
        history,
      },
      {
        signal: controller.signal,
        onSources: (payload) => sendEvent("sources", payload),
        onDelta: (text) => sendEvent("delta", { text }),
        onDone: (payload) => sendEvent("done", payload),
      }
    );
  } catch (err) {
    if (!controller.signal.aborted) {
      sendEvent("error", { error: err?.message || "Unexpected error while answering." });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// Centralized error handler (including multer upload errors)
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "PDF file exceeds the 20 MB upload limit." });
    }
    return res.status(400).json({ error: err.message });
  }

  const status = Number(err?.status) || 500;
  const message = err?.message || "Internal server error.";
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`RAG PDF Studio running at http://localhost:${PORT}`);
});
