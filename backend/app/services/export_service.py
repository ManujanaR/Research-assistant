"""Service for building executive Word (.docx) export documents matching reference styling."""

import io
import json
import re
from typing import Any

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from docx.shared import Inches, Pt, RGBColor

from app.schemas.credibility import DISCLAIMER, CredibilitySignals
from app.schemas.export import ExportMessage
from app.services.export_style import (
    BREAKDOWN_BLOCKS,
    COLOR_AMBER_ACCENT,
    COLOR_BG_ACTION,
    COLOR_BG_ANSWER,
    COLOR_BG_QUESTION,
    COLOR_BG_WHITE,
    COLOR_BG_ZEBRA_LIGHT,
    COLOR_BORDER_AMBER,
    COLOR_BORDER_LIGHT,
    COLOR_CYAN_ACCENT,
    COLOR_NAVY_PRIMARY,
    COLOR_TEXT_MUTED,
    CONTENT_WIDTH_DXA,
    FONT_FAMILY,
    FONT_SIZE_ACTION_TITLE,
    FONT_SIZE_BLOCK_HEADING,
    FONT_SIZE_BODY,
    FONT_SIZE_FOOTER,
    FONT_SIZE_METADATA,
    FONT_SIZE_SECTION_HEADING,
    FONT_SIZE_SOURCES_LABEL,
    FONT_SIZE_SOURCES_PAGES,
    FONT_SIZE_SUBTITLE,
    FONT_SIZE_TABLE_DATA,
    FONT_SIZE_TABLE_HEADER,
    FONT_SIZE_TITLE,
    FOOTER_DISCLAIMER_TEXT,
    HEADER_SUBTITLE,
    HEADING_SECTION_1,
    HEADING_SECTION_2,
    HEADING_SECTION_3,
    HEADING_SECTION_4,
    LABEL_ATTR_DOMAIN,
    LABEL_ATTR_FILE,
    LABEL_ATTR_LENGTH,
    LABEL_ATTR_STATUS,
    LABEL_SIG_CITATIONS,
    LABEL_SIG_REFERENCES,
    LABEL_SIG_VENUE,
    LABEL_YOUR_NOTES,
    LINE_SPACING_ACTION_ITEMS,
    LINE_SPACING_BREAKDOWN,
    MARGIN_BOTTOM_PT,
    MARGIN_LEFT_PT,
    MARGIN_RIGHT_PT,
    MARGIN_TOP_PT,
    PADDING_ACTION_ITEMS,
    PADDING_BREAKDOWN_CELL,
    PADDING_METRICS_DATA,
    PADDING_METRICS_HEADER,
    PADDING_QA_ANSWER,
    PADDING_QA_QUESTION,
    PAGE_HEIGHT_PT,
    PAGE_WIDTH_PT,
    RGB_AMBER_TEXT,
    RGB_CYAN_ACCENT,
    RGB_NAVY_PRIMARY,
    RGB_TEXT_MUTED,
    RGB_TEXT_SLATE,
    RGB_WHITE,
    SPACING_BREAKDOWN_CONTENT_AFTER,
    SPACING_BREAKDOWN_CONTENT_BEFORE,
    SPACING_METADATA_AFTER,
    SPACING_QA_INTER_TURN,
    SPACING_SECTION_1_AFTER,
    SPACING_SECTION_1_BEFORE,
    SPACING_SECTION_2_AFTER,
    SPACING_SECTION_2_BEFORE,
    SPACING_SECTION_3_AFTER,
    SPACING_SECTION_3_BEFORE,
    SPACING_SECTION_4_AFTER,
    SPACING_SECTION_4_BEFORE,
    SPACING_SPACER_MEDIUM,
    SPACING_SPACER_SMALL,
    SPACING_TITLE_AFTER,
    TABLE_METRICS_COL_WIDTHS,
    TABLE_METRICS_HEADERS,
    TITLE_ACTION_ITEMS,
)

NOT_STATED = "Not stated in the paper."
DISCLAIMER_TEXT = FOOTER_DISCLAIMER_TEXT


def _set_cell_margins(cell: Any, top: int, bottom: int, left: int, right: int) -> None:
    """Set inner cell padding in dxa."""
    tcPr = cell._tc.get_or_add_tcPr()
    mar_xml = (
        f"<w:tcMar {nsdecls('w')}>\n"
        f'  <w:top w:w="{top}" w:type="dxa"/>\n'
        f'  <w:bottom w:w="{bottom}" w:type="dxa"/>\n'
        f'  <w:left w:w="{left}" w:type="dxa"/>\n'
        f'  <w:right w:w="{right}" w:type="dxa"/>\n'
        f"</w:tcMar>"
    )
    tcPr.append(parse_xml(mar_xml))


def _set_cell_shading(cell: Any, color_hex: str) -> None:
    """Set background color of a table cell."""
    tcPr = cell._tc.get_or_add_tcPr()
    shd_xml = f'<w:shd {nsdecls("w")} w:fill="{color_hex}"/>'
    tcPr.append(parse_xml(shd_xml))


def _set_cell_borders(
    cell: Any,
    top: tuple[str, str, str] | None = None,
    bottom: tuple[str, str, str] | None = None,
    left: tuple[str, str, str] | None = None,
    right: tuple[str, str, str] | None = None,
) -> None:
    """Set borders for a cell. Each border is a tuple: (val, sz, color)."""
    tcPr = cell._tc.get_or_add_tcPr()
    borders_elm = parse_xml(f"<w:tcBorders {nsdecls('w')}/>")

    for side, border in [
        ("top", top),
        ("left", left),
        ("bottom", bottom),
        ("right", right),
    ]:
        if border:
            val, sz, col = border
            b_xml = parse_xml(
                f'<w:{side} {nsdecls("w")} w:val="{val}" w:sz="{sz}" w:space="0" w:color="{col}"/>'
            )
            borders_elm.append(b_xml)
        else:
            b_xml = parse_xml(f'<w:{side} {nsdecls("w")} w:val="none"/>')
            borders_elm.append(b_xml)

    tcPr.append(borders_elm)


def _format_run(
    run: Any,
    font_name: str = FONT_FAMILY,
    size: Pt = FONT_SIZE_BODY,
    bold: bool | None = None,
    italic: bool | None = None,
    color: RGBColor | None = None,
) -> None:
    """Apply typography attributes to a text run."""
    run.font.name = font_name
    run.font.size = size
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic
    if color is not None:
        run.font.color.rgb = color


def _add_spacer(doc: Document, space_after: Pt = SPACING_SPACER_SMALL) -> None:
    """Add an empty paragraph with explicit space-after to control vertical rhythm."""
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = space_after


def _add_section_heading(
    doc: Document, text: str, space_before: Pt, space_after: Pt
) -> None:
    """Add a section heading matching the executive layout."""
    p = doc.add_paragraph()
    p.paragraph_format.space_before = space_before
    p.paragraph_format.space_after = space_after
    run = p.add_run(text)
    _format_run(
        run,
        size=FONT_SIZE_SECTION_HEADING,
        bold=True,
        color=RGB_NAVY_PRIMARY,
    )


def _add_horizontal_rule(doc: Document) -> None:
    """Add the thin cyan accent horizontal rule beneath the header banner."""
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    c = tbl.rows[0].cells[0]
    c.width = Inches(CONTENT_WIDTH_DXA / 1440.0)

    tcPr = c._tc.get_or_add_tcPr()
    tcPr.append(
        parse_xml(f'<w:tcW {nsdecls("w")} w:type="dxa" w:w="{CONTENT_WIDTH_DXA}"/>')
    )
    _set_cell_shading(c, COLOR_CYAN_ACCENT)

    p = c.paragraphs[0]
    pPr = p._p.get_or_add_pPr()
    pPr.append(
        parse_xml(
            f'<w:spacing {nsdecls("w")} w:before="20" w:after="20" w:line="40" w:lineRule="exact"/>'
        )
    )


def _split_sentences_into_bullets(text: str) -> str:
    """Split key results text strictly at sentence boundaries into bullets without merging."""
    if not text or not text.strip():
        return NOT_STATED

    raw_text = text.strip()

    # If the input text is already bullet-formatted or line-separated
    lines = [line.strip() for line in raw_text.split("\n") if line.strip()]
    if len(lines) > 1 and all(
        line.startswith(("•", "-", "*")) or (line[:2].isdigit() and line[2] in ".)")
        for line in lines
    ):
        cleaned_bullets: list[str] = []
        for line in lines:
            cleaned = line.lstrip("•-*0123456789.) ").strip()
            if cleaned:
                cleaned_bullets.append(f"• {cleaned}")
        return "\n".join(cleaned_bullets) if cleaned_bullets else raw_text

    # Strict sentence boundary splitting matching terminal punctuation followed by space
    pattern = r"(?<=[.!?])\s+(?=[A-Z0-9\"'•\-])"
    sentences = re.split(pattern, raw_text)
    bullets: list[str] = []
    for s in sentences:
        clean_s = s.strip().lstrip("•-* ").strip()
        if clean_s:
            bullets.append(f"• {clean_s}")

    return "\n".join(bullets) if bullets else raw_text


def _resolve_breakdown_content(summary: Any, field_name: str) -> str:
    """Extract and format the content for one of the five breakdown blocks."""
    if summary is None:
        return NOT_STATED

    if field_name == "title_authors_abstract":
        title = ""
        authors = ""
        abstract = ""

        if isinstance(summary, dict):
            header = summary.get("header")
            if isinstance(header, dict):
                title = header.get("title", "")
                authors = header.get("authors", "")
                abstract = header.get("abstract", "")
            elif hasattr(header, "title"):
                title = getattr(header, "title", "")
                authors = getattr(header, "authors", "")
                abstract = getattr(header, "abstract", "")
            elif summary.get("title_authors_abstract"):
                return str(summary["title_authors_abstract"]).strip() or NOT_STATED
        else:
            header = getattr(summary, "header", None)
            if header:
                title = getattr(header, "title", "")
                authors = getattr(header, "authors", "")
                abstract = getattr(header, "abstract", "")
            elif hasattr(summary, "title_authors_abstract"):
                taa = getattr(summary, "title_authors_abstract", None)
                if taa:
                    return str(taa).strip() or NOT_STATED

        parts: list[str] = []
        if title:
            parts.append(title.strip())
        if authors:
            parts.append(f"Authors: {authors.strip()}")
        if abstract:
            parts.append(f"Abstract Synthesis: {abstract.strip()}")

        return "\n\n".join(parts) if parts else NOT_STATED

    # Other 4 fields
    if isinstance(summary, dict):
        raw_val = summary.get(field_name)
    else:
        raw_val = getattr(summary, field_name, None)

    if raw_val is None or not str(raw_val).strip():
        return NOT_STATED

    content_str = str(raw_val).strip()

    if field_name == "key_results":
        return _split_sentences_into_bullets(content_str)

    return content_str


def _add_callout_box(
    doc: Document,
    title_text: str,
    content_text: str,
    bg_color: str = COLOR_BG_ZEBRA_LIGHT,
    left_color: str = COLOR_NAVY_PRIMARY,
    left_sz: str = "24",
    title_size: Pt = FONT_SIZE_BLOCK_HEADING,
    title_color: RGBColor = RGB_NAVY_PRIMARY,
    content_size: Pt = FONT_SIZE_BODY,
    content_color: RGBColor = RGB_TEXT_SLATE,
    line_spacing: float = LINE_SPACING_BREAKDOWN,
    padding: tuple[int, int, int, int] = PADDING_BREAKDOWN_CELL,
) -> None:
    """Create a stylized callout box matching reference executive card design."""
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    c = tbl.rows[0].cells[0]
    c.width = Inches(CONTENT_WIDTH_DXA / 1440.0)

    tcPr = c._tc.get_or_add_tcPr()
    tcPr.append(
        parse_xml(f'<w:tcW {nsdecls("w")} w:type="dxa" w:w="{CONTENT_WIDTH_DXA}"/>')
    )

    _set_cell_shading(c, bg_color)
    _set_cell_borders(
        c,
        top=("single", "4", COLOR_BORDER_LIGHT),
        bottom=("single", "4", COLOR_BORDER_LIGHT),
        left=("single", left_sz, left_color),
        right=("single", "4", COLOR_BORDER_LIGHT),
    )
    _set_cell_margins(c, *padding)

    # Paragraph 0: Card Header
    p0 = c.paragraphs[0]
    p0.paragraph_format.space_before = Pt(0)
    p0.paragraph_format.space_after = Pt(4.0)
    r0 = p0.add_run(title_text)
    _format_run(r0, size=title_size, bold=True, color=title_color)

    # Paragraph 1: Card Content
    p1 = c.add_paragraph()
    p1.paragraph_format.space_before = SPACING_BREAKDOWN_CONTENT_BEFORE
    p1.paragraph_format.space_after = SPACING_BREAKDOWN_CONTENT_AFTER
    p1.paragraph_format.line_spacing = line_spacing
    r1 = p1.add_run(content_text)
    _format_run(r1, size=content_size, bold=False, color=content_color)


def _add_notes_box(
    doc: Document,
    left_border_color: str = COLOR_NAVY_PRIMARY,
    left_border_sz: str = "24",
    padding: tuple[int, int, int, int] = PADDING_BREAKDOWN_CELL,
) -> None:
    """Create an empty 'Your notes' callout box."""
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    c = tbl.rows[0].cells[0]
    c.width = Inches(CONTENT_WIDTH_DXA / 1440.0)

    tcPr = c._tc.get_or_add_tcPr()
    tcPr.append(
        parse_xml(f'<w:tcW {nsdecls("w")} w:type="dxa" w:w="{CONTENT_WIDTH_DXA}"/>')
    )

    _set_cell_shading(c, COLOR_BG_ZEBRA_LIGHT)
    _set_cell_borders(
        c,
        top=("single", "4", COLOR_BORDER_LIGHT),
        bottom=("single", "4", COLOR_BORDER_LIGHT),
        left=("single", left_border_sz, left_border_color),
        right=("single", "4", COLOR_BORDER_LIGHT),
    )
    _set_cell_margins(c, *padding)

    p0 = c.paragraphs[0]
    p0.paragraph_format.space_before = Pt(0)
    p0.paragraph_format.space_after = Pt(4.0)
    r0 = p0.add_run(LABEL_YOUR_NOTES)
    _format_run(
        r0,
        size=FONT_SIZE_BLOCK_HEADING,
        bold=True,
        color=RGB_NAVY_PRIMARY,
    )

    # Empty paragraph ready for user's notes
    p1 = c.add_paragraph()
    p1.paragraph_format.space_before = Pt(0)
    p1.paragraph_format.space_after = Pt(0)
    p1.add_run("")


def _add_footer_with_page_number(section: Any, disclaimer_text: str) -> None:
    """Render footer disclaimer alongside native OpenXML PAGE number field."""
    footer = section.footer
    footer_p = footer.paragraphs[0]
    footer_p.text = ""
    footer_p.paragraph_format.space_before = Pt(0)
    footer_p.paragraph_format.space_after = Pt(0)

    # Disclaimer run
    r_disc = footer_p.add_run(f"{disclaimer_text}  |  Page ")
    _format_run(
        r_disc,
        size=FONT_SIZE_FOOTER,
        bold=False,
        italic=False,
        color=RGB_TEXT_MUTED,
    )

    # PAGE number simple field
    fld = parse_xml(f'<w:fldSimple {nsdecls("w")} w:instr="PAGE"/>')
    footer_p._p.append(fld)
    _format_run(
        footer_p.add_run(" of "),
        size=FONT_SIZE_FOOTER,
        color=RGB_TEXT_MUTED,
    )
    total_pages = parse_xml(f'<w:fldSimple {nsdecls("w")} w:instr="NUMPAGES"/>')
    footer_p._p.append(total_pages)


def _resolve_paper_title(summary: Any, metadata: Any, filename: str) -> str:
    """Extract authoritative paper title or generate clean fallback."""
    if metadata and getattr(metadata, "title", None):
        return str(metadata.title).strip()

    if isinstance(summary, dict):
        header = summary.get("header")
        if isinstance(header, dict) and header.get("title"):
            return str(header["title"]).strip()
        if hasattr(header, "title") and header.title:
            return str(header.title).strip()
        if summary.get("title"):
            return str(summary["title"]).strip()
    elif summary:
        header = getattr(summary, "header", None)
        if header and getattr(header, "title", None):
            return str(header.title).strip()

    # Fallback to cleaned filename
    clean_title = (
        filename.replace(".pdf", "").replace("_", " ").replace("-", " ").strip()
    )
    return clean_title.title() if clean_title else "Research Assistant Report"


def _resolve_paper_authors(summary: Any, metadata: Any) -> str:
    """Extract paper authors or fallback to default label."""
    if metadata and getattr(metadata, "authors", None):
        return str(metadata.authors).strip()

    if isinstance(summary, dict):
        header = summary.get("header")
        if isinstance(header, dict) and header.get("authors"):
            return str(header["authors"]).strip()
        if hasattr(header, "authors") and header.authors:
            return str(header.authors).strip()
        if summary.get("authors"):
            return str(summary["authors"]).strip()
    elif summary:
        header = getattr(summary, "header", None)
        if header and getattr(header, "authors", None):
            return str(header.authors).strip()

    return NOT_STATED


def _add_literature_matrix(doc: Document, rows: list[Any]) -> None:
    if not rows:
        return
    doc.add_page_break()
    doc.add_heading("Literature Review Matrix", level=1)
    fields = [
        ("title", "Paper"),
        ("problem", "Problem"),
        ("methodology", "Methodology"),
        ("dataset_sample", "Dataset / Sample"),
        ("baselines", "Baselines"),
        ("metrics", "Metrics"),
        ("key_results", "Key Results"),
        ("limitations", "Limitations"),
        ("reproducibility", "Reproducibility"),
    ]
    table = doc.add_table(rows=1, cols=len(fields))
    table.style = "Table Grid"
    for cell, (_, heading) in zip(table.rows[0].cells, fields, strict=True):
        cell.text = heading
    for row in rows:
        cells = table.add_row().cells
        for cell, (field, _) in zip(cells, fields, strict=True):
            value = row.get(field) if isinstance(row, dict) else getattr(row, field, "")
            cell.text = str(value or NOT_STATED)


def _export_signals(credibility: Any | None) -> CredibilitySignals:
    """Read both ORM snapshots and response objects without inventing defaults."""
    if credibility is None:
        return CredibilitySignals()
    if isinstance(credibility, dict):
        payload = credibility.get("signals", {})
    else:
        payload = getattr(credibility, "signals", None)
        if payload is None:
            raw = getattr(credibility, "signals_json", None)
            try:
                payload = json.loads(raw) if isinstance(raw, str) else {}
            except (ValueError, TypeError):
                payload = {}
    try:
        return CredibilitySignals.model_validate(payload)
    except (ValueError, TypeError):
        return CredibilitySignals()


def _add_registry_evidence(doc: Any, credibility: Any | None) -> None:
    signals = _export_signals(credibility)
    doc.add_paragraph("Publication & Reporting Signals", style="Heading 2")
    doc.add_paragraph(DISCLAIMER)
    doc.add_paragraph(
        "No recorded update is not proof that a paper has no corrections or retractions."
    )
    if not signals.providers:
        doc.add_paragraph(
            "Registry evidence not available. Upload the paper again to refresh legacy results."
        )
    for provider in signals.providers:
        lines = [f"{provider.provider}: {provider.status.replace('_', ' ')}"]
        if provider.checked_at:
            lines.append(
                f"Retrieved: {provider.checked_at}; lookup: {provider.method}; title agreement: {provider.match_confidence:.0%}"
            )
        if provider.title:
            lines.append(
                f"{'Candidate' if provider.status == 'conflict' else 'Title'}: {provider.title}"
            )
        if provider.doi:
            lines.append(f"DOI: {provider.doi}")
        if provider.record_url:
            lines.append(f"Record: {provider.record_url}")
        if provider.status == "matched":
            if provider.institutions:
                lines.append(
                    "Reported institutions: " + ", ".join(provider.institutions)
                )
            if provider.authors:
                lines.append("Authors: " + ", ".join(provider.authors))
            for label, value in [
                ("Year", provider.year),
                ("Publisher", provider.publisher),
                ("Venue", provider.venue),
                ("Citations", provider.citation_count),
                ("Influential citations", provider.influential_citation_count),
                ("Open access reported", provider.open_access),
            ]:
                if value is not None:
                    lines.append(f"{label}: {value}")
            if provider.retracted:
                lines.append("RETRACTION WARNING: review the registry notice.")
            if provider.corrected:
                lines.append("Correction recorded: review the update.")
            lines.extend(provider.publication_updates)
            lines.extend(f"Repository / host: {r}" for r in provider.repositories)
            if provider.metadata_sources:
                lines.append(
                    "Underlying metadata sources: "
                    + ", ".join(provider.metadata_sources)
                )
            lines.extend(provider.related_resources)
        lines.extend(provider.warnings)
        if provider.message:
            lines.append(provider.message)
        doc.add_paragraph("\n".join(lines))
    doc.add_paragraph(
        f"Local reporting detection: estimated references {signals.reference_count_estimated}; sections {signals.structure_sections_found}/4; limitations detected: {signals.has_limitations_section}; code/data link detected: {signals.open_artifacts_detected}. Detection does not assess quality or availability."
    )


def build_docx(
    summary: Any,
    filename: str,
    date: str,
    messages: list[ExportMessage] | list[dict[str, Any]] | None = None,
    doc_metrics: dict[str, Any] | None = None,
    credibility: Any | None = None,
    metadata: Any | None = None,
    matrix_rows: list[Any] | None = None,
) -> bytes:
    """Build an in-memory executive Word document (.docx) matching ground truth reference layout.

    Uses only python-docx. Writes text as plain runs and never interprets text as markup.
    Never makes external network calls or logs private content.
    """
    doc = Document()

    # -----------------------------------------------------------------------
    # Page setup and margins
    # -----------------------------------------------------------------------
    section = doc.sections[0]
    section.page_width = PAGE_WIDTH_PT
    section.page_height = PAGE_HEIGHT_PT
    section.top_margin = MARGIN_TOP_PT
    section.bottom_margin = MARGIN_BOTTOM_PT
    section.left_margin = MARGIN_LEFT_PT
    section.right_margin = MARGIN_RIGHT_PT

    # Footer
    _add_footer_with_page_number(section, FOOTER_DISCLAIMER_TEXT)

    # -----------------------------------------------------------------------
    # Metadata resolution
    # -----------------------------------------------------------------------
    paper_title = _resolve_paper_title(summary, metadata, filename)
    paper_authors = _resolve_paper_authors(summary, metadata)

    pages_val = 1
    chunks_val = 0
    if doc_metrics:
        pages_val = int(doc_metrics.get("pages", 1) or 1)
        chunks_val = int(doc_metrics.get("chunks", 0) or 0)

    chunks_str = f"{chunks_val} indexed" if chunks_val > 0 else "Indexed"
    total_length_str = (
        f"{pages_val} Pages ({chunks_val} Chunks)"
        if chunks_val > 0
        else (f"{pages_val} Pages" if pages_val > 1 else "1 Page")
    )

    # Resolve credibility payload signals
    venue_status = "Not verified"
    references_status = "Not analyzed"
    citations_status = "Not verified"
    domain_status = "No academic domain"
    is_ref_estimated = True
    is_venue_unverified = True

    if credibility:
        badge = getattr(credibility, "badge_label", None)
        if not badge and isinstance(credibility, dict):
            badge = credibility.get("badge_label")
        if badge:
            venue_status = str(badge)
            if (
                "unindexed" in venue_status.lower()
                or "unverified" in venue_status.lower()
            ):
                is_venue_unverified = True
            elif (
                "indexed" in venue_status.lower() or "verified" in venue_status.lower()
            ):
                is_venue_unverified = False

        sig = getattr(credibility, "signals", None)
        if not sig and isinstance(credibility, dict):
            sig = credibility.get("signals")
        if not sig:
            sig = _export_signals(credibility).model_dump()

        if sig:
            # References
            ref_count = (
                getattr(sig, "reference_count_estimated", None)
                if not isinstance(sig, dict)
                else sig.get("reference_count_estimated")
            )
            if ref_count is not None:
                references_status = f"{ref_count} detected"
            is_ref_est = (
                getattr(sig, "is_reference_count_estimated", None)
                if not isinstance(sig, dict)
                else sig.get("is_reference_count_estimated")
            )
            if is_ref_est is not None:
                is_ref_estimated = bool(is_ref_est)

            if _export_signals(credibility).providers:
                citations_status = "See dated registry evidence"

            # Domain
            affil = (
                getattr(sig, "author_academic_affiliation", None)
                if not isinstance(sig, dict)
                else sig.get("author_academic_affiliation")
            )
            if affil:
                domain_status = "Academic pattern detected (not authenticated)"

            is_venue_unverified = not _export_signals(credibility).matched_venue

    # -----------------------------------------------------------------------
    # Document Header & Metadata Banner
    # -----------------------------------------------------------------------
    # P0: Subtitle and Main Title
    p0 = doc.add_paragraph()
    p0.paragraph_format.space_before = Pt(0)
    p0.paragraph_format.space_after = SPACING_TITLE_AFTER

    r_sub = p0.add_run(f"{HEADER_SUBTITLE}\n")
    _format_run(
        r_sub,
        size=FONT_SIZE_SUBTITLE,
        bold=True,
        color=RGB_CYAN_ACCENT,
    )

    r_title = p0.add_run(paper_title)
    _format_run(
        r_title,
        size=FONT_SIZE_TITLE,
        bold=True,
        color=RGB_NAVY_PRIMARY,
    )

    # P1: Metadata line
    p1 = doc.add_paragraph()
    p1.paragraph_format.space_before = Pt(0)
    p1.paragraph_format.space_after = SPACING_METADATA_AFTER
    metadata_text = f"Generated on {date} | Document Status: Ready ({chunks_str}) | Target: {paper_authors}"
    r_meta = p1.add_run(metadata_text)
    _format_run(
        r_meta,
        size=FONT_SIZE_METADATA,
        italic=True,
        color=RGB_TEXT_MUTED,
    )

    # Horizontal Rule
    _add_horizontal_rule(doc)
    _add_spacer(doc, space_after=Pt(10.0))

    # -----------------------------------------------------------------------
    # Section 1: Document Metrics & Credibility Assessment
    # -----------------------------------------------------------------------
    _add_section_heading(
        doc,
        HEADING_SECTION_1,
        space_before=SPACING_SECTION_1_BEFORE,
        space_after=SPACING_SECTION_1_AFTER,
    )

    tbl_metrics = doc.add_table(rows=5, cols=4)
    tbl_metrics.alignment = WD_TABLE_ALIGNMENT.CENTER
    tblPr = tbl_metrics._tbl.tblPr
    tblPr.append(parse_xml(f'<w:tblLayout {nsdecls("w")} w:type="fixed"/>'))

    # Set column widths across all cells
    for r in tbl_metrics.rows:
        for idx, w in enumerate(TABLE_METRICS_COL_WIDTHS):
            cell = r.cells[idx]
            cell.width = Inches(w / 1440.0)
            tcPr = cell._tc.get_or_add_tcPr()
            tcPr.append(parse_xml(f'<w:tcW {nsdecls("w")} w:type="dxa" w:w="{w}"/>'))

    # Header Row
    hdr_row = tbl_metrics.rows[0]
    for idx, hdr_text in enumerate(TABLE_METRICS_HEADERS):
        cell = hdr_row.cells[idx]
        _set_cell_shading(cell, COLOR_NAVY_PRIMARY)
        _set_cell_margins(cell, *PADDING_METRICS_HEADER)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        run = p.add_run(hdr_text)
        _format_run(
            run,
            size=FONT_SIZE_TABLE_HEADER,
            bold=True,
            color=RGB_WHITE,
        )

    # 4 Data Rows matching ground truth layout
    data_rows = [
        (LABEL_ATTR_FILE, filename, LABEL_SIG_VENUE, venue_status),
        (LABEL_ATTR_LENGTH, total_length_str, LABEL_SIG_REFERENCES, references_status),
        (
            LABEL_ATTR_STATUS,
            "100% Ready (Indexed)",
            LABEL_SIG_CITATIONS,
            citations_status,
        ),
        (
            LABEL_ATTR_DOMAIN,
            domain_status,
            "Identity",
            _export_signals(credibility).identity_status.replace("_", " "),
        ),
    ]

    zebra_fills = [
        COLOR_BG_ZEBRA_LIGHT,
        COLOR_BG_WHITE,
        COLOR_BG_ZEBRA_LIGHT,
        COLOR_BG_WHITE,
    ]

    for row_idx, (attr, val, sig, stat) in enumerate(data_rows, start=1):
        row = tbl_metrics.rows[row_idx]
        fill_col = zebra_fills[row_idx - 1]

        row_cells_data = [
            (attr, True),
            (val, False),
            (sig, True),
            (stat, False),
        ]

        for col_idx, (text_content, is_bold) in enumerate(row_cells_data):
            c = row.cells[col_idx]
            _set_cell_shading(c, fill_col)
            _set_cell_margins(c, *PADDING_METRICS_DATA)
            _set_cell_borders(
                c,
                top=("single", "4", COLOR_BORDER_LIGHT),
                bottom=("single", "4", COLOR_BORDER_LIGHT),
                left=("single", "4", COLOR_BORDER_LIGHT),
                right=("single", "4", COLOR_BORDER_LIGHT),
            )
            p = c.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            run = p.add_run(text_content)
            _format_run(
                run,
                size=FONT_SIZE_TABLE_DATA,
                bold=is_bold,
                color=RGB_TEXT_SLATE,
            )

    _add_spacer(doc, space_after=SPACING_SPACER_MEDIUM)
    _add_registry_evidence(doc, credibility)

    # -----------------------------------------------------------------------
    # Section 2: Executive Research Breakdown
    # -----------------------------------------------------------------------
    _add_section_heading(
        doc,
        HEADING_SECTION_2,
        space_before=SPACING_SECTION_2_BEFORE,
        space_after=SPACING_SECTION_2_AFTER,
    )

    for block_title, field_name in BREAKDOWN_BLOCKS:
        block_text = _resolve_breakdown_content(summary, field_name)
        _add_callout_box(
            doc,
            title_text=block_title,
            content_text=block_text,
            bg_color=COLOR_BG_ZEBRA_LIGHT,
            left_color=COLOR_NAVY_PRIMARY,
            left_sz="24",
            title_size=FONT_SIZE_BLOCK_HEADING,
            title_color=RGB_NAVY_PRIMARY,
            content_size=FONT_SIZE_BODY,
            content_color=RGB_TEXT_SLATE,
            line_spacing=LINE_SPACING_BREAKDOWN,
            padding=PADDING_BREAKDOWN_CELL,
        )
        _add_spacer(doc, space_after=SPACING_SPACER_SMALL)

    # Empty 'Your notes' callout box following breakdown
    _add_notes_box(doc, left_border_color=COLOR_NAVY_PRIMARY, left_border_sz="24")
    _add_spacer(doc, space_after=SPACING_SPACER_MEDIUM)

    # -----------------------------------------------------------------------
    # Section 3: Paper Q&A Assistant Dialogue Transcript
    # -----------------------------------------------------------------------
    _add_section_heading(
        doc,
        HEADING_SECTION_3,
        space_before=SPACING_SECTION_3_BEFORE,
        space_after=SPACING_SECTION_3_AFTER,
    )

    # Group messages into question-answer turns
    msg_list = messages or []
    pairs: list[tuple[Any | None, Any | None]] = []
    i = 0
    while i < len(msg_list):
        msg = msg_list[i]
        role = getattr(msg, "role", None) or (
            msg.get("role") if isinstance(msg, dict) else None
        )
        if role == "user":
            if i + 1 < len(msg_list):
                next_msg = msg_list[i + 1]
                next_role = getattr(next_msg, "role", None) or (
                    next_msg.get("role") if isinstance(next_msg, dict) else None
                )
                if next_role == "assistant":
                    pairs.append((msg, next_msg))
                    i += 2
                    continue
            pairs.append((msg, None))
            i += 1
        elif role == "assistant":
            pairs.append((None, msg))
            i += 1
        else:
            i += 1

    for u_msg, a_msg in pairs:
        q_text = ""
        if u_msg:
            q_text = getattr(u_msg, "text", None) or (
                u_msg.get("text", "") if isinstance(u_msg, dict) else ""
            )

        a_text = ""
        sources_list: list[Any] = []
        if a_msg:
            a_text = getattr(a_msg, "text", None) or (
                a_msg.get("text", "") if isinstance(a_msg, dict) else ""
            )
            sources_list = getattr(a_msg, "sources", None) or (
                a_msg.get("sources", []) if isinstance(a_msg, dict) else []
            )

        # Build turn table: 2 rows if both Q & A exist, else 1 row
        num_rows = 2 if (u_msg and a_msg) else 1
        t_turn = doc.add_table(rows=num_rows, cols=1)
        t_turn.alignment = WD_TABLE_ALIGNMENT.CENTER

        r_idx = 0
        if u_msg:
            c_q = t_turn.rows[r_idx].cells[0]
            c_q.width = Inches(CONTENT_WIDTH_DXA / 1440.0)
            tcPr_q = c_q._tc.get_or_add_tcPr()
            tcPr_q.append(
                parse_xml(
                    f'<w:tcW {nsdecls("w")} w:type="dxa" w:w="{CONTENT_WIDTH_DXA}"/>'
                )
            )
            _set_cell_shading(c_q, COLOR_BG_QUESTION)
            _set_cell_borders(
                c_q,
                top=("single", "4", COLOR_BORDER_LIGHT),
                bottom=("single", "2" if a_msg else "4", COLOR_BORDER_LIGHT),
                left=("single", "16", COLOR_TEXT_MUTED),
                right=("single", "4", COLOR_BORDER_LIGHT),
            )
            _set_cell_margins(c_q, *PADDING_QA_QUESTION)

            pq = c_q.paragraphs[0]
            pq.paragraph_format.space_before = Pt(0)
            pq.paragraph_format.space_after = Pt(2.0)
            rq_tag = pq.add_run("Q: ")
            _format_run(rq_tag, size=FONT_SIZE_BODY, bold=True, color=RGB_TEXT_SLATE)
            rq_body = pq.add_run(str(q_text))
            _format_run(rq_body, size=FONT_SIZE_BODY, bold=False, color=RGB_TEXT_SLATE)

            r_idx += 1

        if a_msg:
            c_a = t_turn.rows[r_idx].cells[0]
            c_a.width = Inches(CONTENT_WIDTH_DXA / 1440.0)
            tcPr_a = c_a._tc.get_or_add_tcPr()
            tcPr_a.append(
                parse_xml(
                    f'<w:tcW {nsdecls("w")} w:type="dxa" w:w="{CONTENT_WIDTH_DXA}"/>'
                )
            )
            _set_cell_shading(c_a, COLOR_BG_ANSWER)
            _set_cell_borders(
                c_a,
                top=("single", "2" if u_msg else "4", COLOR_BORDER_LIGHT),
                bottom=("single", "4", COLOR_BORDER_LIGHT),
                left=("single", "20", COLOR_CYAN_ACCENT),
                right=("single", "4", COLOR_BORDER_LIGHT),
            )
            _set_cell_margins(c_a, *PADDING_QA_ANSWER)

            pa = c_a.paragraphs[0]
            pa.paragraph_format.space_before = Pt(0)
            pa.paragraph_format.space_after = Pt(4.0)
            ra_tag = pa.add_run("A (Session transcript): ")
            _format_run(ra_tag, size=FONT_SIZE_BODY, bold=True, color=RGB_CYAN_ACCENT)
            ra_body = pa.add_run(str(a_text))
            _format_run(ra_body, size=FONT_SIZE_BODY, bold=False, color=RGB_TEXT_SLATE)

            # Grounded citations strictly from stored page numbers
            page_numbers: list[int] = []
            for s in sources_list:
                url = s.get("url") if isinstance(s, dict) else getattr(s, "url", None)
                if url:
                    c_a.add_paragraph(f"Web source: {url}")
                p_num = (
                    getattr(s, "page_number", None)
                    if not isinstance(s, dict)
                    else s.get("page_number")
                )
                if p_num is not None:
                    try:
                        p_int = int(p_num)
                        if p_int not in page_numbers:
                            page_numbers.append(p_int)
                    except (ValueError, TypeError):
                        pass

            if page_numbers:
                p_src = c_a.add_paragraph()
                p_src.paragraph_format.space_before = Pt(2.0)
                p_src.paragraph_format.space_after = Pt(2.0)
                r_src_tag = p_src.add_run("Sources: ")
                _format_run(
                    r_src_tag,
                    size=FONT_SIZE_SOURCES_LABEL,
                    bold=True,
                    color=RGB_TEXT_MUTED,
                )
                pages_str = ", ".join(f"Page {p}" for p in page_numbers)
                r_src_val = p_src.add_run(pages_str)
                _format_run(
                    r_src_val,
                    size=FONT_SIZE_SOURCES_PAGES,
                    bold=True,
                    color=RGB_NAVY_PRIMARY,
                )

        # Empty notes box after each Q&A turn
        _add_spacer(doc, space_after=SPACING_SPACER_SMALL)
        _add_notes_box(
            doc,
            left_border_color=COLOR_TEXT_MUTED,
            left_border_sz="16",
            padding=PADDING_QA_QUESTION,
        )

        # 8pt spacing between turns
        _add_spacer(doc, space_after=SPACING_QA_INTER_TURN)

    # -----------------------------------------------------------------------
    # Section 4: Researcher Annotations & Follow-Up Actions
    # -----------------------------------------------------------------------
    _add_section_heading(
        doc,
        HEADING_SECTION_4,
        space_before=SPACING_SECTION_4_BEFORE,
        space_after=SPACING_SECTION_4_AFTER,
    )

    action_items: list[str] = []
    if is_venue_unverified:
        action_items.append("Confirm the publication venue manually.")
    if is_ref_estimated:
        action_items.append("Check the reference list against the original.")
    if domain_status == "No academic domain":
        action_items.append("Verify author affiliations.")

    if not action_items:
        action_items.append(
            "Review the registry evidence and assess the research methods and findings."
        )

    action_text = "\n".join(
        f"{idx}. {item}" for idx, item in enumerate(action_items, start=1)
    )

    # Amber stylized callout box matching reference Table 9
    tbl_act = doc.add_table(rows=1, cols=1)
    tbl_act.alignment = WD_TABLE_ALIGNMENT.CENTER
    c_act = tbl_act.rows[0].cells[0]
    c_act.width = Inches(CONTENT_WIDTH_DXA / 1440.0)

    tcPr_act = c_act._tc.get_or_add_tcPr()
    tcPr_act.append(
        parse_xml(f'<w:tcW {nsdecls("w")} w:type="dxa" w:w="{CONTENT_WIDTH_DXA}"/>')
    )
    _set_cell_shading(c_act, COLOR_BG_ACTION)
    _set_cell_borders(
        c_act,
        top=("single", "4", COLOR_BORDER_AMBER),
        bottom=("single", "4", COLOR_BORDER_AMBER),
        left=("single", "20", COLOR_AMBER_ACCENT),
        right=("single", "4", COLOR_BORDER_AMBER),
    )
    _set_cell_margins(c_act, *PADDING_ACTION_ITEMS)

    p_act0 = c_act.paragraphs[0]
    p_act0.paragraph_format.space_before = Pt(0)
    p_act0.paragraph_format.space_after = Pt(4.0)
    r_act0 = p_act0.add_run(TITLE_ACTION_ITEMS)
    _format_run(
        r_act0,
        size=FONT_SIZE_ACTION_TITLE,
        bold=True,
        color=RGB_AMBER_TEXT,
    )

    p_act1 = c_act.add_paragraph()
    p_act1.paragraph_format.space_before = Pt(0)
    p_act1.paragraph_format.space_after = Pt(0)
    p_act1.paragraph_format.line_spacing = LINE_SPACING_ACTION_ITEMS
    r_act1 = p_act1.add_run(action_text)
    _format_run(
        r_act1,
        size=FONT_SIZE_BODY,
        bold=False,
        color=RGB_TEXT_SLATE,
    )

    _add_literature_matrix(doc, matrix_rows or [])
    bio = io.BytesIO()
    doc.save(bio)
    return bio.getvalue()


def build_multi_docx(
    papers: list[dict[str, Any]],
    date: str,
    messages: list[ExportMessage] | None = None,
    matrix_rows: list[Any] | None = None,
) -> bytes:
    """Build an editable workspace report matching the readable reference layout."""
    doc = Document()
    section = doc.sections[0]
    section.page_width = Pt(595.0)
    section.page_height = Pt(842.0)
    section.top_margin = Pt(52.0)
    section.bottom_margin = Pt(55.0)
    section.left_margin = Pt(52.0)
    section.right_margin = Pt(52.0)
    _add_footer_with_page_number(section, f"Research Workspace Report · {date}")

    styles = doc.styles
    styles["Normal"].font.name = "Georgia"
    styles["Normal"].font.size = Pt(10.5)
    styles["Normal"].font.color.rgb = RGBColor(0x17, 0x20, 0x33)

    eyebrow = doc.add_paragraph()
    eyebrow.paragraph_format.space_after = Pt(4)
    _format_run(
        eyebrow.add_run("LITERATURE SYNTHESIS & REVIEW"),
        font_name="Arial",
        size=Pt(9.5),
        bold=True,
        color=RGB_NAVY_PRIMARY,
    )
    title_paragraph = doc.add_paragraph()
    title_paragraph.paragraph_format.space_after = Pt(5)
    _format_run(
        title_paragraph.add_run("Research Workspace Report"),
        font_name="Georgia",
        size=Pt(25),
        bold=True,
        color=RGBColor(0x11, 0x18, 0x27),
    )
    generated = doc.add_paragraph()
    generated.paragraph_format.space_after = Pt(12)
    _format_run(
        generated.add_run("Generated: "), font_name="Arial", size=Pt(9), bold=True
    )
    _format_run(
        generated.add_run(date), font_name="Arial", size=Pt(9), color=RGB_TEXT_MUTED
    )
    _format_run(
        generated.add_run("  ·  Papers Included: "),
        font_name="Arial",
        size=Pt(9),
        bold=True,
    )
    _format_run(
        generated.add_run(str(len(papers))),
        font_name="Arial",
        size=Pt(9),
        color=RGB_TEXT_MUTED,
    )

    _add_callout_box(
        doc,
        title_text="Reporting Scope",
        content_text="Each paper is reported independently below. Cross-paper statements appear only in the Workspace Q&A Transcript.",
        bg_color="F5F7FA",
        left_color="3154A4",
        left_sz="20",
        title_size=Pt(9.5),
        title_color=RGB_TEXT_SLATE,
        content_size=Pt(9.5),
        content_color=RGB_TEXT_SLATE,
        line_spacing=1.15,
        padding=(100, 100, 140, 140),
    )
    _add_spacer(doc, Pt(9))

    for index, paper in enumerate(papers, start=1):
        summary = paper["summary"]
        title = paper["title"]
        if index > 1:
            _add_horizontal_rule(doc)
            _add_spacer(doc, Pt(8))

        paper_label = doc.add_paragraph()
        paper_label.paragraph_format.space_after = Pt(3)
        _format_run(
            paper_label.add_run(f"PAPER {index:02d}"),
            font_name="Arial",
            size=Pt(9.5),
            bold=True,
            color=RGB_NAVY_PRIMARY,
        )
        paper_title = doc.add_paragraph()
        paper_title.paragraph_format.space_after = Pt(7)
        _format_run(
            paper_title.add_run(str(title)),
            font_name="Georgia",
            size=Pt(16),
            bold=True,
            color=RGBColor(0x11, 0x18, 0x27),
        )

        credibility = paper.get("credibility")
        badge = getattr(credibility, "badge_label", None) if credibility else None
        metadata_rows = [
            ("Attribute", "Record Details"),
            ("Authors", _resolve_paper_authors(summary, paper.get("metadata"))),
            (
                "Identity",
                _export_signals(credibility).identity_status.replace("_", " "),
            ),
            ("Indexing Source", badge or "Not verified"),
        ]
        table = doc.add_table(rows=len(metadata_rows), cols=2)
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        for row_index, row_data in enumerate(metadata_rows):
            for column_index, value in enumerate(row_data):
                cell = table.rows[row_index].cells[column_index]
                _set_cell_margins(cell, 75, 75, 100, 100)
                _set_cell_borders(
                    cell,
                    top=("single", "4", COLOR_BORDER_LIGHT),
                    bottom=("single", "4", COLOR_BORDER_LIGHT),
                    left=("single", "4", COLOR_BORDER_LIGHT),
                    right=("single", "4", COLOR_BORDER_LIGHT),
                )
                if row_index == 0 or column_index == 0:
                    _set_cell_shading(cell, "EEF2F7")
                paragraph = cell.paragraphs[0]
                paragraph.paragraph_format.space_after = Pt(0)
                _format_run(
                    paragraph.add_run(str(value)),
                    font_name="Arial",
                    size=Pt(8.5),
                    bold=row_index == 0 or column_index == 0,
                    color=RGB_TEXT_SLATE,
                )
        _add_spacer(doc, Pt(6))
        _add_registry_evidence(doc, credibility)

        for heading, field_name in BREAKDOWN_BLOCKS:
            display_heading = heading.lstrip("■ ").upper()
            content = _resolve_breakdown_content(summary, field_name)
            if field_name == "title_authors_abstract":
                display_heading = "ABSTRACT SYNTHESIS"
                header = summary.get("header") if isinstance(summary, dict) else None
                if isinstance(header, dict):
                    content = str(header.get("abstract") or NOT_STATED)
            heading_paragraph = doc.add_paragraph()
            heading_paragraph.paragraph_format.space_before = Pt(7)
            heading_paragraph.paragraph_format.space_after = Pt(3)
            _format_run(
                heading_paragraph.add_run(display_heading),
                font_name="Arial",
                size=Pt(9.5),
                bold=True,
                color=RGB_NAVY_PRIMARY,
            )
            if field_name == "key_results":
                content = _split_sentences_into_bullets(content)
            content_paragraph = doc.add_paragraph(content)
            content_paragraph.paragraph_format.space_after = Pt(4)
            content_paragraph.paragraph_format.line_spacing = 1.15

        _add_spacer(doc, Pt(7))

    _add_horizontal_rule(doc)
    session = doc.add_paragraph()
    session.paragraph_format.space_before = Pt(10)
    session.paragraph_format.space_after = Pt(3)
    _format_run(
        session.add_run("SESSION LOG"),
        font_name="Arial",
        size=Pt(9.5),
        bold=True,
        color=RGB_NAVY_PRIMARY,
    )
    transcript_title = doc.add_paragraph()
    transcript_title.paragraph_format.space_after = Pt(8)
    _format_run(
        transcript_title.add_run("Workspace Q&A Transcript"),
        font_name="Georgia",
        size=Pt(16),
        bold=True,
        color=RGBColor(0x11, 0x18, 0x27),
    )
    for message in messages or []:
        details: list[str] = []
        if message.scope_document_hashes:
            titles = [
                paper["title"]
                for paper in papers
                if paper["doc_hash"] in message.scope_document_hashes
            ]
            if titles:
                details.append("Active Scope: " + "; ".join(titles))
        content = message.text
        for source in message.sources:
            if source.url:
                details.append(
                    f"Web source — {source.document_title or source.url}: {source.url}"
                )
                continue
            title = source.document_title or source.doc_hash or "Document"
            page = (
                f"page {source.page_number}"
                if source.page_number
                else "page unavailable"
            )
            snippet = f": {source.snippet}" if source.snippet else ""
            details.append(f"Source — {title}, {page}{snippet}")
        if details:
            content += "\n\n" + "\n".join(details)
        _add_callout_box(
            doc,
            title_text="QUESTION" if message.role == "user" else "ANSWER",
            content_text=content,
            bg_color="F8FAFC" if message.role == "user" else "F4F7FC",
            left_color="64748B" if message.role == "user" else "3154A4",
            left_sz="18",
            title_size=Pt(8),
            title_color=RGB_NAVY_PRIMARY,
            content_size=Pt(9.5),
            content_color=RGB_TEXT_SLATE,
            line_spacing=1.15,
            padding=(90, 90, 130, 130),
        )
        _add_spacer(doc, Pt(4))

    if not messages:
        empty = doc.add_paragraph("No conversation was included in this export.")
        empty.runs[0].italic = True
        empty.runs[0].font.color.rgb = RGB_TEXT_MUTED

    _add_literature_matrix(doc, matrix_rows or [])
    bio = io.BytesIO()
    doc.save(bio)
    return bio.getvalue()
