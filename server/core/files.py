"""حفظ الملفات الأصلية والتحقق منها ومعاينتها واستخراج نصوصها."""
import hashlib
import io
import logging
import os
import shutil
import subprocess
import tempfile
import uuid
import zipfile
from pathlib import Path

import pypdfium2 as pdfium
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageOps

log = logging.getLogger("core.files")
MIME = {
    "pdf": "application/pdf",
    "doc": "application/msword",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xls": "application/vnd.ms-excel",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp",
}
IMAGES = {"jpg", "jpeg", "png", "webp"}
OFFICE = {"doc", "docx", "xls", "xlsx"}
MAX_PREVIEW_PAGES = 300
Image.MAX_IMAGE_PIXELS = 120_000_000


class FileError(ValueError):
    pass


def full_path(rel):
    path = (settings.MEDIA_ROOT / rel).resolve()
    if not path.is_relative_to(Path(settings.MEDIA_ROOT).resolve()):
        raise FileError("مسار غير صالح")
    return path


def _check_content(path, ext):
    """مطابقة المحتوى الفعلي للامتداد، فلا يُقبل ملف تنفيذي باسم pdf."""
    with open(path, "rb") as f:
        head = f.read(1024)
    ok = False
    if ext == "pdf":
        ok = b"%PDF-" in head
        if ok:
            try:
                pdfium.PdfDocument(str(path)).close()
            except pdfium.PdfiumError:
                raise FileError("ملف PDF تالف أو محمي بكلمة مرور")
    elif ext in ("doc", "xls"):
        ok = head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    elif ext in ("docx", "xlsx"):
        try:
            with zipfile.ZipFile(path) as z:
                names = z.namelist()
                ok = ("word/document.xml" if ext == "docx" else "xl/workbook.xml") in names
                if any(n.lower().endswith("vbaproject.bin") for n in names):
                    raise FileError("الملفات التي تحتوي على وحدات ماكرو غير مقبولة")
        except zipfile.BadZipFile:
            ok = False
    elif ext in IMAGES:
        try:
            with Image.open(path) as im:
                ok = im.format in ("JPEG", "PNG", "WEBP")
                im.verify()
        except Exception:
            ok = False
    if not ok:
        raise FileError("محتوى الملف لا يطابق نوعه أو أنه تالف")


def _new_path(folder, ext):
    now = timezone.localdate()
    rel = f"{folder}/{now:%Y}/{now:%m}/{uuid.uuid4()}.{ext}"
    path = full_path(rel)
    path.parent.mkdir(parents=True, exist_ok=True)
    return rel, path


def store(name, chunks, folder):
    """يحفظ ملفاً جديداً ويعيد حقوله."""
    name = os.path.basename(name.replace("\\", "/")).strip()[-255:] or "ملف"
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in MIME:
        raise FileError("نوع الملف غير مدعوم. الأنواع المقبولة: PDF وWord وExcel والصور")
    rel, path = _new_path(folder, ext)
    digest, size, limit = hashlib.sha256(), 0, settings.MAX_UPLOAD_MB * 1024 * 1024
    try:
        with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as out:
            for chunk in chunks:
                size += len(chunk)
                if size > limit:
                    raise FileError(f"حجم الملف يتجاوز الحد المسموح ({settings.MAX_UPLOAD_MB} م.ب)")
                digest.update(chunk)
                out.write(chunk)
        if not size:
            raise FileError("الملف فارغ")
        _check_content(path, ext)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return {"name": name, "ext": ext, "size": size, "sha256": digest.hexdigest(), "path": rel}


def copy(file, folder):
    """نسخة مستقلة على القرص من ملف محفوظ."""
    rel, path = _new_path(folder, file.ext)
    shutil.copyfile(full_path(file.path), path)
    os.chmod(path, 0o600)
    return {"name": file.name, "ext": file.ext, "size": file.size, "sha256": file.sha256, "path": rel}


def discard(file):
    path = full_path(file.path)
    shutil.rmtree(_cache_dir(file), ignore_errors=True)
    transaction.on_commit(lambda: path.unlink(missing_ok=True))


def _cache_dir(file):
    return settings.MEDIA_ROOT / ".preview" / str(file.id)


def office_to_pdf(src, out_dir):
    with tempfile.TemporaryDirectory() as profile:
        try:
            subprocess.run(
                ["soffice", f"-env:UserInstallation=file://{profile}", "--headless", "--norestore",
                 "--convert-to", "pdf", "--outdir", str(out_dir), str(src)],
                check=True, timeout=120, capture_output=True)
        except FileNotFoundError:
            raise FileError("محوّل ملفات Office غير مثبت على الخادم")
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as e:
            log.warning("office conversion failed: %s", e)
            raise FileError("تعذر تحويل الملف للمعاينة")
    result = Path(out_dir) / (Path(src).stem + ".pdf")
    if not result.exists():
        raise FileError("تعذر تحويل الملف للمعاينة")
    return result


def as_pdf(file):
    """مسار نسخة PDF للعرض أو الطباعة، دون المساس بالأصل."""
    src = full_path(file.path)
    if not src.exists():
        raise FileError("الملف الأصلي غير موجود على الخادم")
    if file.ext == "pdf":
        return src
    target = _cache_dir(file) / "view.pdf"
    if target.exists():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        if file.ext in OFFICE:
            made = office_to_pdf(src, tmp)
        else:
            made = Path(tmp) / "img.pdf"
            with Image.open(src) as im:
                ImageOps.exif_transpose(im).convert("RGB").save(made, "PDF", resolution=150)
        os.replace(made, target)
    return target


def page_count(file):
    if file.ext in IMAGES:
        return 1
    pdf = pdfium.PdfDocument(str(as_pdf(file)))
    try:
        return min(len(pdf), MAX_PREVIEW_PAGES)
    finally:
        pdf.close()


def page_image(file, number):
    """صورة صفحة واحدة للمعاينة، فلا يغادر الملف الأصلي الخادم لمن لا يملك صلاحية التنزيل."""
    target = _cache_dir(file) / f"{number}.jpg"
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        if file.ext in IMAGES:
            if number != 1:
                raise FileError("الصفحة غير موجودة")
            with Image.open(full_path(file.path)) as im:
                image = ImageOps.exif_transpose(im).convert("RGB")
            image.thumbnail((1600, 2400))
        else:
            pdf = pdfium.PdfDocument(str(as_pdf(file)))
            try:
                if not 1 <= number <= min(len(pdf), MAX_PREVIEW_PAGES):
                    raise FileError("الصفحة غير موجودة")
                page = pdf[number - 1]
                scale = min(1400 / max(page.get_width(), 1), 4)
                image = page.render(scale=scale).to_pil().convert("RGB")
            finally:
                pdf.close()
        buf = io.BytesIO()
        image.save(buf, "JPEG", quality=85)
        tmp = target.with_suffix(f".{uuid.uuid4().hex}.tmp")
        tmp.write_bytes(buf.getvalue())
        os.replace(tmp, target)
    return target


# ---------- استخراج النصوص ----------
def _ocr_image(image):
    import pytesseract
    return pytesseract.image_to_string(image, lang="ara+eng", timeout=90)


def extract_text(file, max_pages=40):
    src = full_path(file.path)
    if file.ext == "docx":
        import docx
        d = docx.Document(str(src))
        cells = [cell.text for t in d.tables for r in t.rows for cell in r.cells]
        return "\n".join([p.text for p in d.paragraphs] + cells).strip()
    if file.ext == "xlsx":
        import openpyxl
        wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
        rows = (" ".join(str(v) for v in row if v is not None) for ws in wb for row in ws.iter_rows(values_only=True))
        return "\n".join(r for r in rows if r)[:500_000]
    if file.ext in IMAGES:
        with Image.open(src) as im:
            return _ocr_image(ImageOps.exif_transpose(im).convert("L")).strip()
    pdf = pdfium.PdfDocument(str(as_pdf(file)))
    try:
        out = []
        for i in range(min(len(pdf), max_pages)):
            page = pdf[i]
            text = page.get_textpage().get_text_bounded().strip()
            if len(text) < 15:  # صفحة ممسوحة ضوئياً
                text = _ocr_image(page.render(scale=2.5).to_pil().convert("L")).strip()
            out.append(text)
        return "\n\n".join(t for t in out if t)
    finally:
        pdf.close()
