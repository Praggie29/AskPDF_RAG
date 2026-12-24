# AskPDF

A full-stack **Retrieval-Augmented Generation (RAG)** web application for uploading PDFs and asking questions with page-level citations, built with **Node.js**, **Express**, **LangChain**, **Pinecone** (Documents API with hybrid semantic + full-text search & reranking, plus legacy Records API support), and **Groq**.

## Features

- **Drag-and-drop PDF upload & ingestion** (up to 20 MB per file, plus one-click indexing for the bundled sample PDF)
- **Batched vector indexing** (`96` records/batch) with page-level metadata (`source`, `doc_id`, `page`, `chunk_index`) and clean re-ingestion
- **Multi-document library** — scope chat to a single PDF or search across all documents, and delete documents from Pinecone
- **Streaming answers (SSE)** with abort/stop support
- **Inline clickable citations (`[1]`, `[2]`)** linked to collapsible source cards showing filename, page number, relevance score, and exact chunk text
- **Pinecone reranking** (`bge-reranker-v2-m3`) toggle with automatic fallback to vector search
- **Conversation memory** — follow-up questions are rewritten into standalone search queries before retrieval
- **Strict grounding & relevance threshold** — reduces hallucinations on out-of-scope questions
- **Evaluation script** (`npm run eval`) to benchmark pass rate, source count, and latency across retrieval configs

## Architecture

```mermaid
flowchart LR
    U[Browser UI] -->|Upload PDF| API[Express API]
    API -->|PDFLoader + Splitter| ING[Chunk + Metadata]
    ING -->|Batched upsertRecords| PC[(Pinecone Index\nmultilingual-e5-large)]
    U -->|Question + History| API
    API -->|Rewrite Follow-up| LLM[Groq LLM\nopenai/gpt-oss-120b]
    API -->|searchRecords + Rerank| PC
    PC -->|Top-K Chunks + Pages| API
    API -->|Grounded Prompt + SSE Stream| LLM
    LLM -->|Tokens + Citations| U
```

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**  
   Copy `.env.example` to `.env` and fill in your API keys:
   ```bash
   GROQ_API_KEY=your_groq_api_key
   PINECONE_API_KEY=your_pinecone_api_key
   PINECONE_INDEX=your_pinecone_index_name
   PINECONE_NAMESPACE=novabyte-policy
   ```

3. **Create the Pinecone index** (first time only)
   ```bash
   npm run create-index
   ```

4. **Start the app**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` in your browser.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm start` | Start the web app and API server (`server.js`) |
| `npm run dev` | Start with auto-reload (`node --watch server.js`) |
| `npm run create-index` | Create the integrated-embedding Pinecone index |
| `npm run ingest` | Ingest the sample PDF (or pass a path: `npm run ingest -- path/to/file.pdf`) |
| `npm run ask -- "question"` | Run a one-off RAG query from the terminal |
| `npm run eval` | Compare retrieval configs (`topK`, reranking) on sample Q&A cases |

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Check env configuration, index/namespace, and LLM model |
| `GET` | `/api/documents` | List ingested documents |
| `POST` | `/api/ingest` | Upload and ingest a PDF (`multipart/form-data`, field `file`) |
| `POST` | `/api/ingest/sample` | Ingest the bundled sample PDF |
| `DELETE` | `/api/documents/:docId` | Delete a document's chunks from Pinecone and library |
| `POST` | `/api/ask` | Non-streaming RAG query returning `{ answer, sources, rewrittenQuery, metrics }` |
| `POST` | `/api/ask/stream` | Streaming RAG query via Server-Sent Events (`sources`, `delta`, `done`, `error`) |

## Project Structure

```text
├── public/
│   ├── index.html      # Responsive workspace UI
│   ├── styles.css      # Dark-theme styling
│   └── app.js          # Streaming chat, upload, citations & controls
├── src/
│   ├── pinecone.js     # Pinecone v10 client & config helpers
│   ├── llm.js          # Groq LLM invocation + streaming wrapper
│   ├── createIndex.js  # Index creation (multilingual-e5-large)
│   ├── registry.js     # Local document metadata registry (data/documents.json)
│   ├── ingest.js       # PDF loading, chunking, metadata & batched upsert
│   ├── rag.js          # Query rewriting, search, reranking, prompt & streaming
│   ├── ask.js          # CLI query tool
│   └── eval.js         # Evaluation benchmark script
├── server.js           # Express API + static file server
├── .env.example        # Environment variable template
└── package.json
```

## Notes & Trade-offs

- **Local registry (`data/documents.json`):** Tracks uploaded filenames, page counts, and chunk counts without requiring an extra SQL database. For multi-instance production deployments, replace `src/registry.js` with Postgres/MongoDB.
- **Scanned PDFs:** `PDFLoader` extracts embedded text only; scanned image PDFs require OCR before ingestion.
- **Pinecone reranking:** Enabled by default with `bge-reranker-v2-m3`. If the model is unavailable on a given plan/region, retrieval automatically falls back to vector similarity search.
