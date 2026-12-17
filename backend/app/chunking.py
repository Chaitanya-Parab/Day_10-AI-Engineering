from dataclasses import dataclass
from typing import Literal


SeparatorName = Literal["paragraph", "newline", "sentence"]

SEPARATOR_VALUES: dict[str, str] = {
    "paragraph": "\n\n",
    "newline": "\n",
    "sentence": ". ",
}


@dataclass(frozen=True)
class SourceSpan:
    start: int
    end: int
    page_number: int | None = None
    section_heading: str | None = None


def validate_chunk_settings(
    chunk_size: int, overlap: int, separators: list[str]
) -> None:
    if not 100 <= chunk_size <= 1500:
        raise ValueError("Chunk size must be between 100 and 1500 characters.")
    if not 0 <= overlap <= 500:
        raise ValueError("Overlap must be between 0 and 500 characters.")
    if overlap >= chunk_size:
        raise ValueError("Overlap must be smaller than the chunk size.")
    if not separators:
        raise ValueError("Select at least one separator.")
    unknown = set(separators) - set(SEPARATOR_VALUES)
    if unknown:
        raise ValueError(f"Unknown separator(s): {', '.join(sorted(unknown))}.")


def _preferred_boundary(
    text: str,
    lower: int,
    upper: int,
    target: int,
    chunk_size: int,
    separators: list[str],
) -> int | None:
    """Choose a natural split near the target, honoring separator priority."""
    margin = max(1, chunk_size // 4)
    search_lower = max(lower, target - margin)
    search_upper = min(upper, target + margin)

    for separator_name in separators:
        separator = SEPARATOR_VALUES[separator_name]
        position = text.find(
            separator, max(0, search_lower - len(separator) + 1)
        )
        closest = None
        while position != -1 and position + len(separator) <= search_upper:
            boundary = position + len(separator)
            if boundary >= search_lower and (
                closest is None or abs(boundary - target) < abs(closest - target)
            ):
                closest = boundary
            position = text.find(separator, position + 1)
        if closest is not None:
            return closest
    return None


def _chunk_ranges(
    text: str, chunk_size: int, overlap: int, separators: list[str]
) -> list[tuple[int, int]]:
    """Recursively split character ranges, preferring natural text boundaries."""
    if not text:
        return []

    step = chunk_size - overlap
    chunk_count = max(1, (len(text) - overlap + step - 1) // step)

    def split_range(start: int, end: int, count: int) -> list[tuple[int, int]]:
        if end - start <= chunk_size:
            return [(start, end)]

        left_count = count // 2
        right_count = count - left_count
        left_capacity = left_count * chunk_size - (left_count - 1) * overlap
        right_capacity = right_count * chunk_size - (right_count - 1) * overlap
        lower = max(start + overlap + 1, end - right_capacity + overlap)
        upper = min(end - 1, start + left_capacity)
        target = min(upper, max(lower, start + left_capacity))
        boundary = _preferred_boundary(
            text, lower, upper, target, chunk_size, separators
        )
        if boundary is None:
            boundary = target

        # Split the requested chunk count in half; both ranges share the overlap.
        return [
            *split_range(start, boundary, left_count),
            *split_range(boundary - overlap, end, right_count),
        ]

    return split_range(0, len(text), chunk_count)


def _source_metadata(
    start: int, end: int, source_spans: list[SourceSpan]
) -> tuple[int | None, str | None]:
    matching = [
        span
        for span in source_spans
        if span.start < end and span.end > start
    ]
    page_number = next(
        (span.page_number for span in matching if span.page_number is not None),
        None,
    )
    section_heading = next(
        (span.section_heading for span in matching if span.section_heading),
        None,
    )
    return page_number, section_heading


def generate_chunks(
    text: str,
    *,
    chunk_size: int,
    overlap: int,
    separators: list[str],
    source_spans: list[SourceSpan] | None = None,
    source_filename: str = "Pasted text",
) -> list[dict]:
    """Split text by preferred separators with character-based size and overlap."""
    validate_chunk_settings(chunk_size, overlap, separators)
    if not text.strip():
        return []

    spans = source_spans or []
    ranges = _chunk_ranges(text, chunk_size, overlap, separators)
    chunks = []
    for chunk_id, (start, end) in enumerate(ranges, start=1):
        page_number, section_heading = _source_metadata(start, end, spans)
        chunks.append(
            {
                "id": chunk_id,
                "text": text[start:end],
                "character_count": end - start,
                "overlap_prefix_length": 0 if chunk_id == 1 else min(overlap, end - start),
                "source_filename": source_filename,
                "page_number": page_number,
                "section_heading": section_heading,
                "start": start,
                "end": end,
            }
        )
    return chunks
