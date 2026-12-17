import re
from pathlib import Path
from typing import Any


HEADING_PATTERNS = (
    re.compile(r"^#{1,6}\s+(.+)$"),
    re.compile(r"^(?:\d+(?:\.\d+)*\.?\s+)[A-Z][^\n]{1,100}$"),
)


def _heading_for_line(line: str) -> str | None:
    stripped = line.strip()
    if not stripped or len(stripped) > 100:
        return None
    for pattern in HEADING_PATTERNS:
        match = pattern.match(stripped)
        if match:
            return match.group(1).strip() if stripped.startswith("#") else stripped
    letters = [character for character in stripped if character.isalpha()]
    if letters and len(letters) <= 80 and all(
        character.isupper() for character in letters
    ):
        return stripped
    if (
        len(stripped.split()) <= 8
        and not stripped.endswith((".", "!", "?", ",", ";"))
        and stripped[0].isupper()
    ):
        return stripped
    return None


def _page_sources(
    text: str,
    *,
    page_number: int | None,
    current_section: str | None,
    offset: int,
) -> tuple[list[dict[str, Any]], str | None]:
    sources = []
    position = 0
    section = current_section
    for line in text.splitlines(keepends=True):
        heading = _heading_for_line(line)
        if heading:
            section = heading
        if line.strip():
            sources.append(
                {
                    "start": offset + position,
                    "end": offset + position + len(line),
                    "page_number": page_number,
                    "section_heading": section,
                }
            )
        position += len(line)
    if position < len(text) and text[position:].strip():
        sources.append(
            {
                "start": offset + position,
                "end": offset + len(text),
                "page_number": page_number,
                "section_heading": section,
            }
        )
    return sources, section


def detect_text_sources(text: str) -> list[dict[str, Any]]:
    sources, _ = _page_sources(
        text, page_number=None, current_section=None, offset=0
    )
    return sources


def extract_pdf_file(data: bytes, filename: str) -> dict[str, Any]:
    try:
        import fitz

        with fitz.open(stream=data, filetype="pdf") as document:
            if document.is_encrypted and not document.authenticate(""):
                raise ValueError("Password-protected PDFs are not supported.")
            if document.page_count == 0:
                raise ValueError("This PDF contains no pages.")
            pages = [page.get_text("text") for page in document]
    except ValueError:
        raise
    except Exception as error:
        raise ValueError("Unable to extract text from this PDF.") from error

    text_parts = []
    sources = []
    offset = 0
    section = None
    for page_number, page_text in enumerate(pages, start=1):
        if page_number > 1:
            separator = "\n\n"
            text_parts.append(separator)
            offset += len(separator)
        text_parts.append(page_text)
        page_sources, section = _page_sources(
            page_text,
            page_number=page_number,
            current_section=section,
            offset=offset,
        )
        sources.extend(page_sources)
        offset += len(page_text)

    return {
        "filename": filename,
        "text": "".join(text_parts),
        "sources": sources,
        "page_count": len(pages),
    }


def extract_document(data: bytes, filename: str) -> dict[str, Any]:
    extension = Path(filename).suffix.lower()
    if extension == ".pdf":
        return extract_pdf_file(data, filename)
    raise ValueError("Unsupported file type. Upload a PDF document.")
