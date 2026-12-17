# Text Chunking Visualizer

ChunkLab is a local, full-stack playground for seeing how character-based
document chunking works in a Retrieval-Augmented Generation (RAG) pipeline.
It uses a recursive separator-first splitter; it does not call an LLM or use
mock chunk results.

## Features

- Choose either pasted text or one PDF document as the source.
- Extract PDF text with page numbers and detect common section-heading styles.
- Tune chunk size (100–1,500 characters), overlap (0–500 characters), and
  preferred paragraph, newline, and sentence separators.
- Inspect source metadata and see repeated overlap highlighted in each chunk.
- Review chunk analytics and compare an alternate size/overlap configuration.
- Process documents locally through the FastAPI backend.

## Project layout

```text
backend/
  app/
    chunking.py       # Recursive character splitter and metadata mapping
    documents.py      # PDF extraction and heading detection
    main.py           # FastAPI routes and request validation
  tests/
frontend/
  src/
    App.jsx           # Interactive visualizer
    styles.css        # Responsive interface
```

## Requirements

- Python 3.10+
- Node.js 18+

## Run locally

Open two terminals from the project root.

### 1. Start the API

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8001
```

The API is available at <http://127.0.0.1:8001>; interactive API docs are at
<http://127.0.0.1:8001/docs>.

### 2. Start the frontend

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally
<http://localhost:5173>). Vite proxies `/api` requests to the local backend.

## Test and build

From the project root:

```powershell
cd backend
python -m pip install pytest
python -m pytest
```

In another terminal:

```powershell
cd frontend
npm install
npm run build
```

## API overview

- `POST /api/documents/extract` — multipart PDF upload (`file`).
  Returns extracted `text`, source spans, page count, and filename.
- `POST /api/chunks` — JSON text, source spans, and chunk settings. Returns
  actual chunks with character counts and source metadata, plus analytics.
- `GET /api/health` — API readiness check.

Each chunk is capped at the requested character size, including its overlap.
The splitter prefers selected natural separators and falls back to a character
boundary when no selected separator fits. PDF page and detected section
metadata are attached to the source spans and carried into generated chunks.
