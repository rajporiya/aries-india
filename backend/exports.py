"""Stdlib-only export helpers: real PDF (1.4) and Excel (.xlsx OOXML) builders."""
import io
import re
import zipfile
from datetime import datetime
from xml.sax.saxutils import escape as _xml_escape


# ---------------------------------------------------------------------------
# PDF
# ---------------------------------------------------------------------------
_PDF_REPL = {
    "\u20b9": "Rs.", "\u2014": "-", "\u2013": "-", "\u2018": "'", "\u2019": "'",
    "\u201c": '"', "\u201d": '"', "\u2026": "...", "\u2264": "<=", "\u2265": ">=",
    "\u2192": "->", "\u2190": "<-", "\u2022": "*", "\u00b7": "-", "\u2713": "OK",
    "\u26a0": "!", "\u20ac": "EUR", "\u00a3": "GBP",
}


def _pdf_text(v):
    s = str(v if v is not None else "")
    for k, x in _PDF_REPL.items():
        s = s.replace(k, x)
    s = s.replace("\r", " ").replace("\n", " ").replace("\t", "  ")
    try:
        s.encode("latin-1")
    except Exception:
        s = s.encode("latin-1", "replace").decode("latin-1")
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _wrap(text, width):
    out = []
    for raw in str(text if text is not None else "").replace("\t", "    ").split("\n"):
        if not raw:
            out.append("")
            continue
        while len(raw) > width:
            cut = raw.rfind(" ", 0, width)
            if cut < width * 0.45:
                cut = width
            out.append(raw[:cut].rstrip())
            raw = raw[cut:].lstrip()
        out.append(raw)
    return out or [""]


def make_pdf(title, lines, subtitle="", generated_at=None):
    """Build a real, valid PDF document (Helvetica, A4, multi-page) as bytes."""
    W, H = 595, 842
    left, top, bottom = 40, H - 44, 42
    body_size, title_size, sub_size = 8.6, 15.5, 8.8
    line_h = 13.0
    max_lines_first = int((top - 58 - bottom) / line_h)
    max_lines_next = int((top - 28 - bottom) / line_h)
    gen = generated_at or datetime.now().strftime("%Y-%m-%d %H:%M")
    wrapped = []
    for ln in (lines or []):
        wrapped.extend(_wrap(ln, 108))
    if not wrapped:
        wrapped = ["(no data)"]
    chunks = []
    i = 0
    cap = max_lines_first
    while i < len(wrapped) or not chunks:
        chunks.append(wrapped[i:i + cap])
        i += cap
        cap = max_lines_next
    total_pages = len(chunks)

    font1_id, font2_id = 3, 4
    page_obj_ids = []
    objects = {}  # id -> bytes body

    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    # ids reserved: 1 catalog, 2 pages, 3/4 fonts, content+page start at 5
    next_id = 5
    for pi, chunk in enumerate(chunks):
        cmds = []
        y = top
        if pi == 0:
            cmds.append("BT /F2 %s Tf %s %s Td (%s) Tj ET" % (title_size, left, y, _pdf_text(title)))
            y -= 20
            if subtitle:
                cmds.append("BT /F1 %s Tf %s %s Td (%s) Tj ET" % (sub_size, left, y, _pdf_text(subtitle)))
                y -= 14
            cmds.append("BT /F1 7.5 Tf %s %s Td (%s) Tj ET" % (left, y, _pdf_text("Generated: " + gen)))
            y -= 8
            cmds.append("0.55 0.6 0.65 RG 0.7 w %s %s m %s %s l S" % (left, y, W - left, y))
            y -= 14
        else:
            cmds.append("BT /F2 9 Tf %s %s Td (%s) Tj ET" % (left, y, _pdf_text(title + " (continued)")))
            y -= 16
        for ln in chunk:
            if ln.startswith("## "):
                cmds.append("BT /F2 %s Tf %s %.1f Td (%s) Tj ET" % (body_size + 0.8, left, y, _pdf_text(ln[3:])))
            elif ln.startswith("# "):
                cmds.append("BT /F2 %s Tf %s %.1f Td (%s) Tj ET" % (body_size + 1.6, left, y, _pdf_text(ln[2:])))
            else:
                cmds.append("BT /F1 %s Tf %s %.1f Td (%s) Tj ET" % (body_size, left, y, _pdf_text(ln)))
            y -= line_h
        y = bottom - 8
        cmds.append("0.55 0.6 0.65 RG 0.4 w %s %s m %s %s l S" % (left, bottom - 4, W - left, bottom - 4))
        cmds.append("BT /F1 7.5 Tf %s %s Td (%s) Tj ET" % (left, bottom - 16, _pdf_text("Aries India Research - generated report")))
        cmds.append("BT /F1 7.5 Tf %s %s Td (%s) Tj ET" % (W - left - 55, bottom - 16, _pdf_text("Page %d of %d" % (pi + 1, total_pages))))
        stream = "\n".join(cmds).encode("latin-1", "replace")
        content_id = next_id; next_id += 1
        objects[content_id] = b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"
        page_id = next_id; next_id += 1
        objects[page_id] = ("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> /Contents %d 0 R >>" % (W, H, font1_id, font2_id, content_id)).encode("ascii")
        page_obj_ids.append(page_id)
    objects[2] = ("<< /Type /Pages /Kids [%s] /Count %d >>" % (" ".join("%d 0 R" % p for p in page_obj_ids), total_pages)).encode("ascii")
    objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
    objects[4] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = {}
    max_id = max(objects.keys())
    for oid in range(1, max_id + 1):
        if oid not in objects:
            continue
        offsets[oid] = len(out)
        out += ("%d 0 obj\n" % oid).encode("ascii") + objects[oid] + b"\nendobj\n"
    xref_pos = len(out)
    out += ("xref\n0 %d\n" % (max_id + 1)).encode("ascii")
    out += b"0000000000 65535 f \n"
    for oid in range(1, max_id + 1):
        if oid in offsets:
            out += ("%010d 00000 n \n" % offsets[oid]).encode("ascii")
        else:
            out += b"0000000000 65535 f \n"
    out += ("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (max_id + 1, xref_pos)).encode("ascii")
    return bytes(out)


# ---------------------------------------------------------------------------
# XLSX (real OOXML workbook)
# ---------------------------------------------------------------------------
def _col_letter(idx):
    s = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        s = chr(65 + rem) + s
    return s


def _xlsx_cell(r, c, v, style=0):
    ref = "%s%d" % (_col_letter(c), r)
    st = (' s="%d"' % style) if style else ""
    if isinstance(v, bool):
        v = "Yes" if v else "No"
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if v != v or v in (float("inf"), float("-inf")):
            return '<c r="%s"%s t="inlineStr"><is><t>-</t></is></c>' % (ref, st)
        return '<c r="%s"%s><v>%s</v></c>' % (ref, st, repr(float(v)) if isinstance(v, float) else str(int(v)))
    txt = "" if v is None else str(v)
    txt = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", txt)
    return '<c r="%s"%s t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>' % (ref, st, _xml_escape(txt))


def make_xlsx(rows, sheet_name="Report"):
    """Build a real .xlsx (Office Open XML) workbook as bytes from list-of-lists rows."""
    sheet_name = re.sub(r"[\[\]\*\?/\\:]", "-", str(sheet_name or "Report"))[:31] or "Report"
    rows = list(rows or [])
    max_cols = max([len(r) for r in rows] + [1])
    col_widths = [10] * max_cols
    for r in rows[:400]:
        for ci, v in enumerate(r):
            ln = len(str(v if v is not None else ""))
            if ln + 2 > col_widths[ci]:
                col_widths[ci] = min(60, ln + 2)
    cols_xml = "".join('<col min="%d" max="%d" width="%d" customWidth="1"/>' % (i + 1, i + 1, w) for i, w in enumerate(col_widths))
    sheet_rows = []
    for ri, row in enumerate(rows, 1):
        style = 1 if ri == 1 else 0
        cells = "".join(_xlsx_cell(ri, ci, v, style) for ci, v in enumerate(row, 1))
        sheet_rows.append('<row r="%d">%s</row>' % (ri, cells))
    sheet_xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                 '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                 '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
                 '<cols>%s</cols><sheetData>%s</sheetData></worksheet>' % (cols_xml, "".join(sheet_rows)))
    content_types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                     '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                     '<Default Extension="xml" ContentType="application/xml"/>'
                     '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                     '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                     '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
                     '</Types>')
    root_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                 '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                 '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                 '</Relationships>')
    workbook = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets><sheet name="%s" sheetId="1" r:id="rId1"/></sheets></workbook>' % _xml_escape(sheet_name))
    wb_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
               '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
               '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
               '</Relationships>')
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
              '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
              '<fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>'
              '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
              '<fill><patternFill patternType="solid"><fgColor rgb="FF0D9488"/><bgColor indexed="64"/></patternFill></fill></fills>'
              '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
              '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
              '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
              '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>'
              '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
              '</styleSheet>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", root_rels)
        z.writestr("xl/workbook.xml", workbook)
        z.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        z.writestr("xl/styles.xml", styles)
        z.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return buf.getvalue()
