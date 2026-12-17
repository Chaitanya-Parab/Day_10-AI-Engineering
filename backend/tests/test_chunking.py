import pytest

from app.chunking import SourceSpan, generate_chunks, validate_chunk_settings
from app.documents import detect_text_sources


def test_chunks_respect_size_overlap_and_source_metadata():
    text = ("Sentence one. Sentence two. " * 20).strip()
    chunks = generate_chunks(
        text,
        chunk_size=120,
        overlap=20,
        separators=["sentence", "newline"],
        source_spans=[SourceSpan(0, len(text), 3, "Overview")],
        source_filename="Pasted text",
    )

    assert len(chunks) > 1
    assert all(chunk["character_count"] <= 120 for chunk in chunks)
    assert all(chunk["page_number"] == 3 for chunk in chunks)
    assert all(chunk["section_heading"] == "Overview" for chunk in chunks)
    assert chunks[1]["text"].startswith(chunks[0]["text"][-20:])
    assert chunks[1]["overlap_prefix_length"] == 20


def test_empty_document_returns_no_chunks():
    assert generate_chunks(
        " \n ",
        chunk_size=100,
        overlap=0,
        separators=["paragraph"],
    ) == []


def test_long_paragraph_is_split_without_exceeding_limit_or_losing_text():
    text = "x" * 10000
    chunks = generate_chunks(
        text,
        chunk_size=100,
        overlap=0,
        separators=["paragraph"],
    )

    assert len(chunks) == 100
    assert all(chunk["character_count"] <= 100 for chunk in chunks)
    assert "".join(chunk["text"] for chunk in chunks) == text


@pytest.mark.parametrize(
    ("chunk_size", "overlap"),
    [(99, 0), (100, 100), (100, 501)],
)
def test_invalid_chunk_configuration_is_rejected(chunk_size, overlap):
    with pytest.raises(ValueError):
        validate_chunk_settings(chunk_size, overlap, ["paragraph"])


def test_pasted_text_can_detect_section_headings():
    sources = detect_text_sources("Overview\n\nA paragraph with useful information.")

    assert sources[0]["section_heading"] == "Overview"
    assert sources[-1]["section_heading"] == "Overview"


def test_pdf_extraction_preserves_page_numbers():
    import fitz

    document = fitz.open()
    first_page = document.new_page()
    first_page.insert_text((72, 72), "INTRODUCTION\nFirst page text")
    second_page = document.new_page()
    second_page.insert_text((72, 72), "Second page text")

    from app.documents import extract_pdf_file

    result = extract_pdf_file(document.tobytes(), "guide.pdf")
    document.close()

    assert result["page_count"] == 2
    assert any(source["page_number"] == 1 for source in result["sources"])
    assert any(source["page_number"] == 2 for source in result["sources"])
