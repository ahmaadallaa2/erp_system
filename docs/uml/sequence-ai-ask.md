# Sequence — Document Process & Ask

**Status:** Implemented (Ollama required for ask)

```mermaid
sequenceDiagram
  participant SPA
  participant API as DocumentViewSet
  participant Proc as DocumentProcessingService
  participant FAISS as FaissStoreService
  participant QA as QAService
  participant Ollama as Ollama llama3

  SPA->>API: POST /documents/ (multipart)
  API-->>SPA: Document uploaded
  SPA->>API: POST /documents/{id}/process/
  API->>Proc: process(document)
  Proc->>Proc: extract → chunk → save DocumentChunk
  Proc->>FAISS: build_document_index
  Proc-->>API: status=ready

  SPA->>API: POST /documents/{id}/ask/ {question}
  API->>QA: ask
  QA->>FAISS: semantic retrieve top-k
  QA->>Ollama: prompt + citations context
  Ollama-->>QA: answer
  QA-->>SPA: answer + citations
```
