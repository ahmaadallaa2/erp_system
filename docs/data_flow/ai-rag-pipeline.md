# AI RAG Data Flow (Implemented)

```mermaid
flowchart LR
  Upload[PDF/DOCX upload] --> Doc[(Document row)]
  Doc --> Extract[pypdf / python-docx]
  Extract --> Chunk["chunks 1200 / overlap 150"]
  Chunk --> Emb["sentence-transformers<br/>all-MiniLM-L6-v2"]
  Emb --> Chunks[(DocumentChunk + embedding JSON)]
  Emb --> FAISS["FAISS IndexFlatIP<br/>MEDIA_ROOT"]
  Ask[User question] --> Retrieve[top-k similarity]
  Retrieve --> Prompt[QAService prompt]
  Prompt --> Ollama[llama3]
  Ollama --> Answer[answer + citations]
```

**Does not** read sales/inventory/GL tables. Isolated by design (`apps/ai_assistant/README.md`).
