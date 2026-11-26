# Existing Document RAG (Prior Work — Implemented)

## Scope

Module `apps.ai_assistant` — company-scoped PDF/DOCX Q&A. **Does not** query or mutate ERP transactional tables.

## Pipeline

1. Upload → `Document` (`uploaded`), size cap `AI_DOCUMENT_MAX_UPLOAD_MB` (default 20).
2. Process → extract (`pypdf` / `python-docx`) → chunk (1200 / 150) → `DocumentChunk` → embeddings `all-MiniLM-L6-v2` → FAISS `IndexFlatIP` under `MEDIA_ROOT/ai_assistant/faiss/...`.
3. Search → semantic and keyword endpoints.
4. Ask → retrieve top-k → `langchain_ollama` / community Ollama → model **`llama3`** → answer + citations.

## API prefix

`/api/ai-assistant/documents/` — see [../api/endpoint-inventory.md](../api/endpoint-inventory.md).

## AuthZ gap

`AIUser` / `AIAdmin` groups exist; Document ViewSet gates only authenticated company members (**Partial**).

## Constraints

- Synchronous processing on request thread
- Per-document FAISS indexes
- No OCR for scans
- Ask fails if Ollama/`llama3` unavailable
- Tests cover serializers/extraction more than full RAG quality

## Frontend

`AiAssistantPage.tsx` — upload, process, ask, keyword vs semantic comparison.
