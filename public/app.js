const state = {
  selectedDocId: null,
  selectedDocName: "All PDFs",
  documents: [],
  history: [],
  isStreaming: false,
  abortController: null,
};

const els = {
  sidebar: document.getElementById("sidebar"),
  sidebarBackdrop: document.getElementById("sidebarBackdrop"),
  menuBtn: document.getElementById("menuBtn"),
  dropzone: document.getElementById("dropzone"),
  dropzoneTitle: document.getElementById("dropzoneTitle"),
  dropzoneSubtitle: document.getElementById("dropzoneSubtitle"),
  pdfInput: document.getElementById("pdfInput"),
  allDocsBtn: document.getElementById("allDocsBtn"),
  docList: document.getElementById("docList"),
  docCount: document.getElementById("docCount"),
  emptyDocs: document.getElementById("emptyDocs"),
  scopeText: document.getElementById("scopeText"),
  clearChatBtn: document.getElementById("clearChatBtn"),
  chatFeed: document.getElementById("chatFeed"),
  welcomeState: document.getElementById("welcomeState"),
  welcomeTitle: document.getElementById("welcomeTitle"),
  welcomeDesc: document.getElementById("welcomeDesc"),
  welcomeUploadBtn: document.getElementById("welcomeUploadBtn"),
  starterRow: document.getElementById("starterRow"),
  chatForm: document.getElementById("chatForm"),
  questionInput: document.getElementById("questionInput"),
  sendBtn: document.getElementById("sendBtn"),
  stopBtn: document.getElementById("stopBtn"),
  toastContainer: document.getElementById("toastContainer"),
};

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3600);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(
    /\[(\d{1,2})\]/g,
    '<button type="button" class="cite-pill" data-cite="$1" title="View source $1">[$1]</button>'
  );
  return html;
}

function renderMarkdown(rawText) {
  if (!rawText) return "";

  const blocks = [];
  const codeFenceRegex = /```[\w-]*\n?([\s\S]*?)```/g;
  let lastIdx = 0;
  let match;

  while ((match = codeFenceRegex.exec(rawText)) !== null) {
    if (match.index > lastIdx) {
      blocks.push({ type: "text", content: rawText.slice(lastIdx, match.index) });
    }
    blocks.push({ type: "code", content: match[1] });
    lastIdx = codeFenceRegex.lastIndex;
  }
  if (lastIdx < rawText.length) {
    blocks.push({ type: "text", content: rawText.slice(lastIdx) });
  }

  return blocks
    .map((block) => {
      if (block.type === "code") {
        return `<pre><code>${escapeHtml(block.content.replace(/\n$/, ""))}</code></pre>`;
      }

      const lines = block.content.split("\n");
      const out = [];
      let inList = null;

      const closeList = () => {
        if (inList) {
          out.push(`</${inList}>`);
          inList = null;
        }
      };

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          closeList();
          continue;
        }

        const ulMatch = line.match(/^[-*•]\s+(.+)/);
        const olMatch = line.match(/^\d+\.\s+(.+)/);

        if (ulMatch) {
          if (inList !== "ul") {
            closeList();
            out.push("<ul>");
            inList = "ul";
          }
          out.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
        } else if (olMatch) {
          if (inList !== "ol") {
            closeList();
            out.push("<ol>");
            inList = "ol";
          }
          out.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
        } else {
          closeList();
          out.push(`<p>${formatInlineMarkdown(line)}</p>`);
        }
      }

      closeList();
      return out.join("");
    })
    .join("");
}

function scrollToBottom() {
  els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
}

function updateWelcomeState() {
  const hasDocs = state.documents.length > 0;
  if (hasDocs) {
    els.welcomeTitle.textContent = "Ask anything about your PDF";
    els.welcomeDesc.textContent =
      state.selectedDocId
        ? `Ready to answer questions from "${state.selectedDocName}".`
        : "Your PDFs are ready. Ask a question below and click any citation to check the exact page.";
    els.welcomeUploadBtn.hidden = true;
    els.starterRow.hidden = false;
  } else {
    els.welcomeTitle.textContent = "Upload a PDF to get started";
    els.welcomeDesc.textContent =
      "Upload any PDF from the left sidebar, then ask questions and get instant answers with page references.";
    els.welcomeUploadBtn.hidden = false;
    els.starterRow.hidden = true;
  }
}

function updateScopeUI() {
  els.allDocsBtn.classList.toggle("active", state.selectedDocId === null);
  els.scopeText.textContent = state.selectedDocName;
  for (const item of els.docList.querySelectorAll(".doc-item")) {
    item.classList.toggle("active", item.dataset.docId === state.selectedDocId);
  }
  updateWelcomeState();
}

function renderDocuments() {
  const count = state.documents.length;
  els.docCount.textContent = String(count);
  els.emptyDocs.hidden = count > 0;
  els.allDocsBtn.hidden = count < 2;
  els.docList.innerHTML = "";

  for (const doc of state.documents) {
    const row = document.createElement("div");
    row.className = "doc-item";
    row.dataset.docId = doc.docId;
    if (state.selectedDocId === doc.docId) row.classList.add("active");

    const main = document.createElement("div");
    main.className = "doc-item-main";
    const metaParts = [];
    if (doc.pages) metaParts.push(`${doc.pages} ${doc.pages === 1 ? "page" : "pages"}`);

    main.innerHTML = `
      <div class="doc-name" title="${escapeHtml(doc.filename)}">${escapeHtml(doc.filename)}</div>
      <div class="doc-meta">${escapeHtml(metaParts.join(" · "))}</div>
    `;

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "doc-delete";
    delBtn.title = `Remove ${doc.filename}`;
    delBtn.setAttribute("aria-label", `Remove ${doc.filename}`);
    delBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    `;

    row.addEventListener("click", (e) => {
      if (e.target.closest(".doc-delete")) return;
      state.selectedDocId = doc.docId;
      state.selectedDocName = doc.filename;
      updateScopeUI();
      closeMobileSidebar();
    });

    delBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await handleDeleteDocument(doc);
    });

    row.appendChild(main);
    row.appendChild(delBtn);
    els.docList.appendChild(row);
  }

  updateWelcomeState();
}

async function fetchDocuments() {
  try {
    const res = await fetch("/api/documents");
    if (!res.ok) throw new Error("Failed to load PDFs");
    const data = await res.json();
    state.documents = Array.isArray(data.documents) ? data.documents : [];

    if (
      state.selectedDocId &&
      !state.documents.some((d) => d.docId === state.selectedDocId)
    ) {
      state.selectedDocId = null;
      state.selectedDocName = "All PDFs";
    }

    if (state.documents.length === 1 && !state.selectedDocId) {
      state.selectedDocId = state.documents[0].docId;
      state.selectedDocName = state.documents[0].filename;
    }

    renderDocuments();
    updateScopeUI();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function setUploadingState(isUploading, label = "Processing PDF...") {
  els.dropzone.classList.toggle("uploading", isUploading);
  if (isUploading) {
    els.dropzoneTitle.textContent = label;
    els.dropzoneSubtitle.textContent = "Reading pages, please wait...";
  } else {
    els.dropzoneTitle.textContent = "Upload PDF";
    els.dropzoneSubtitle.textContent = "Drag & drop or click to choose a file";
  }
}

async function handlePdfUpload(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    showToast("Please choose a PDF file.", "error");
    return;
  }

  setUploadingState(true, `Uploading ${file.name}...`);
  try {
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/ingest", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Upload failed");

    showToast(`"${data.document.filename}" is ready!`, "success");
    state.selectedDocId = data.document.docId;
    state.selectedDocName = data.document.filename;
    await fetchDocuments();
    closeMobileSidebar();
    els.questionInput.focus();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setUploadingState(false);
    els.pdfInput.value = "";
  }
}

async function handleDeleteDocument(doc) {
  if (!window.confirm(`Remove "${doc.filename}"?`)) return;

  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(doc.docId)}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to remove PDF");

    showToast(`Removed "${doc.filename}"`, "success");
    await fetchDocuments();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function appendUserMessage(text) {
  els.welcomeState.hidden = true;
  const msg = document.createElement("div");
  msg.className = "message user";
  const bubble = document.createElement("div");
  bubble.className = "user-bubble";
  bubble.textContent = text;
  msg.appendChild(bubble);
  els.chatFeed.appendChild(msg);
  scrollToBottom();
}

function createAssistantMessage() {
  const msg = document.createElement("div");
  msg.className = "message assistant";
  msg.innerHTML = `
    <div class="assistant-card">
      <div class="assistant-body"><span class="typing-cursor"></span></div>
      <div class="sources-wrap" hidden>
        <details class="sources-details">
          <summary class="sources-toggle">Sources</summary>
          <div class="sources-list"></div>
        </details>
      </div>
    </div>
  `;

  els.chatFeed.appendChild(msg);
  scrollToBottom();

  const bodyEl = msg.querySelector(".assistant-body");
  const sourcesWrap = msg.querySelector(".sources-wrap");
  const sourcesDetails = msg.querySelector(".sources-details");
  const sourcesToggle = msg.querySelector(".sources-toggle");
  const sourcesList = msg.querySelector(".sources-list");

  bodyEl.addEventListener("click", (e) => {
    const pill = e.target.closest(".cite-pill");
    if (!pill) return;
    const refNum = pill.dataset.cite;
    sourcesDetails.open = true;
    const card = sourcesList.querySelector(`[data-ref="${refNum}"]`);
    if (card) {
      for (const c of sourcesList.querySelectorAll(".source-card")) {
        c.classList.remove("highlighted");
      }
      card.classList.add("highlighted");
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      setTimeout(() => card.classList.remove("highlighted"), 2400);
    }
  });

  return {
    setSources(sources = []) {
      if (!sources.length) return;
      sourcesWrap.hidden = false;
      sourcesToggle.textContent = `View ${sources.length} source${sources.length === 1 ? "" : "s"}`;
      sourcesList.innerHTML = sources
        .map((s) => {
          const pageLabel = s.page ? `Page ${s.page}` : "PDF";
          return `
            <div class="source-card" data-ref="${escapeHtml(s.ref)}">
              <div class="source-head">
                <span class="source-ref">[${escapeHtml(s.ref)}]</span>
                <span>${escapeHtml(s.source)} · ${escapeHtml(pageLabel)}</span>
              </div>
              <div class="source-snippet">${escapeHtml(s.text)}</div>
            </div>
          `;
        })
        .join("");
    },
    setAnswer(text, streaming = false) {
      const rendered = renderMarkdown(text);
      bodyEl.innerHTML = streaming
        ? `${rendered}<span class="typing-cursor"></span>`
        : rendered;
      scrollToBottom();
    },
    setError(message) {
      bodyEl.innerHTML = `<div class="error-text">${escapeHtml(message)}</div>`;
    },
  };
}

function setStreamingUI(active) {
  state.isStreaming = active;
  els.sendBtn.disabled = active;
  els.stopBtn.hidden = !active;
}

async function askQuestion(rawQuestion) {
  const question = rawQuestion.trim();
  if (!question || state.isStreaming) return;

  appendUserMessage(question);
  els.questionInput.value = "";
  autoResizeTextarea();

  const assistantUI = createAssistantMessage();
  const controller = new AbortController();
  state.abortController = controller;
  setStreamingUI(true);

  let fullAnswer = "";

  try {
    const res = await fetch("/api/ask/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        question,
        docId: state.selectedDocId,
        history: state.history.slice(-6),
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || "Something went wrong.");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";

      for (const frame of frames) {
        const lines = frame.split("\n");
        let event = "message";
        let dataStr = "";

        for (const line of lines) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
        }

        if (!dataStr) continue;
        let payload;
        try {
          payload = JSON.parse(dataStr);
        } catch {
          continue;
        }

        if (event === "sources") {
          assistantUI.setSources(payload.sources);
        } else if (event === "delta") {
          fullAnswer += payload.text || "";
          assistantUI.setAnswer(fullAnswer, true);
        } else if (event === "done") {
          fullAnswer = payload.answer ?? fullAnswer;
          assistantUI.setAnswer(fullAnswer, false);
        } else if (event === "error") {
          throw new Error(payload.error || "Something went wrong.");
        }
      }
    }

    if (fullAnswer) {
      state.history.push({ role: "user", content: question });
      state.history.push({ role: "assistant", content: fullAnswer });
    }
  } catch (err) {
    if (err.name === "AbortError") {
      assistantUI.setAnswer(fullAnswer || "_Stopped._", false);
    } else {
      assistantUI.setError(err.message);
      showToast(err.message, "error");
    }
  } finally {
    state.abortController = null;
    setStreamingUI(false);
  }
}

function autoResizeTextarea() {
  els.questionInput.style.height = "auto";
  els.questionInput.style.height = `${Math.min(els.questionInput.scrollHeight, 160)}px`;
}

function openMobileSidebar() {
  els.sidebar.classList.add("open");
  els.sidebarBackdrop.classList.add("open");
}

function closeMobileSidebar() {
  els.sidebar.classList.remove("open");
  els.sidebarBackdrop.classList.remove("open");
}

// Events
els.menuBtn.addEventListener("click", openMobileSidebar);
els.sidebarBackdrop.addEventListener("click", closeMobileSidebar);

els.welcomeUploadBtn.addEventListener("click", () => els.pdfInput.click());

els.allDocsBtn.addEventListener("click", () => {
  state.selectedDocId = null;
  state.selectedDocName = "All PDFs";
  updateScopeUI();
  closeMobileSidebar();
});

els.pdfInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) handlePdfUpload(file);
});

els.dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  els.dropzone.classList.add("dragover");
});
els.dropzone.addEventListener("dragleave", () => {
  els.dropzone.classList.remove("dragover");
});
els.dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  els.dropzone.classList.remove("dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file) handlePdfUpload(file);
});

els.chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  askQuestion(els.questionInput.value);
});

els.questionInput.addEventListener("input", autoResizeTextarea);
els.questionInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    askQuestion(els.questionInput.value);
  }
});

els.stopBtn.addEventListener("click", () => {
  state.abortController?.abort();
});

els.clearChatBtn.addEventListener("click", () => {
  state.history = [];
  for (const node of [...els.chatFeed.querySelectorAll(".message")]) {
    node.remove();
  }
  els.welcomeState.hidden = false;
  updateWelcomeState();
});

for (const chip of document.querySelectorAll(".starter-chip")) {
  chip.addEventListener("click", () => {
    askQuestion(chip.dataset.question || "");
  });
}

fetchDocuments();
