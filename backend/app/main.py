from typing import Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .chunking import SourceSpan, generate_chunks
from .documents import detect_text_sources, extract_document


app = FastAPI(title="Text Chunking Visualizer API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SourceSpanInput(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    page_number: int | None = Field(default=None, ge=1)
    section_heading: str | None = None


class ChunkRequest(BaseModel):
    text: str
    source_filename: str = "Pasted text"
    sources: list[SourceSpanInput] = Field(default_factory=list)
    chunk_size: int = Field(ge=100, le=1500)
    overlap: int = Field(ge=0, le=500)
    separators: list[Literal["paragraph", "newline", "sentence"]]


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/documents/extract")
async def extract_uploaded_document(file: UploadFile = File(...)) -> dict:
    filename = file.filename or ""
    if len(filename) > 255:
        raise HTTPException(status_code=400, detail="Filename is too long.")
    data = await file.read(20 * 1024 * 1024 + 1)
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Maximum upload size is 20 MB.")
    try:
        return extract_document(data, filename)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/api/chunks")
def create_chunks(request: ChunkRequest) -> dict:
    try:
        source_data = request.sources or [
            SourceSpanInput(**source) for source in detect_text_sources(request.text)
        ]
        chunks = generate_chunks(
            request.text,
            chunk_size=request.chunk_size,
            overlap=request.overlap,
            separators=request.separators,
            source_spans=[
                SourceSpan(**source.model_dump()) for source in source_data
            ],
            source_filename=request.source_filename,
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    total_characters = len(request.text)
    sizes = [chunk["character_count"] for chunk in chunks]
    return {
        "chunks": chunks,
        "metadata": {
            "total_characters": total_characters,
            "total_chunks": len(chunks),
            "average_chunk_size": (
                round(sum(sizes) / len(sizes), 1) if sizes else 0
            ),
            "largest_chunk": max(sizes, default=0),
            "smallest_chunk": min(sizes, default=0),
            "overlap_size": request.overlap,
        },
    }
