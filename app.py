"""تطبيق تنزيل فيديوهات انستقرام وفيسبوك عن طريق الرابط."""
import os
import re
import shutil
import tempfile
import threading
from urllib.parse import urlparse

from flask import Flask, jsonify, request, send_file, send_from_directory, after_this_request
import yt_dlp

app = Flask(__name__, static_folder="static")

ALLOWED_HOSTS = (
    "instagram.com", "instagr.am",
    "facebook.com", "fb.watch", "fb.com",
)
URL_RE = re.compile(r"https?://[^\s]+")


def clean_url(raw: str):
    """يستخرج الرابط ويتأكد أنه من انستقرام أو فيسبوك فقط."""
    m = URL_RE.search(raw or "")
    if not m:
        return None
    url = m.group(0)
    host = (urlparse(url).hostname or "").lower()
    if not any(host == h or host.endswith("." + h) for h in ALLOWED_HOSTS):
        return None
    return url


def platform_of(url: str) -> str:
    host = urlparse(url).hostname or ""
    return "instagram" if "insta" in host else "facebook"


BASE_OPTS = {"quiet": True, "no_warnings": True, "noplaylist": True}


@app.get("/")
def index():
    return send_from_directory("static", "index.html")


@app.post("/api/info")
def info():
    url = clean_url((request.get_json(silent=True) or {}).get("url", ""))
    if not url:
        return jsonify(error="الرابط غير صالح. ألصق رابط فيديو من انستقرام أو فيسبوك."), 400
    try:
        with yt_dlp.YoutubeDL({**BASE_OPTS, "skip_download": True}) as ydl:
            d = ydl.extract_info(url, download=False)
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "login" in msg.lower() or "private" in msg.lower():
            msg = "هذا الفيديو خاص أو يحتاج تسجيل دخول، ولا يمكن تنزيله."
        else:
            msg = "تعذّر جلب الفيديو. تأكد أن الرابط عام وصحيح."
        return jsonify(error=msg), 422
    if d.get("_type") == "playlist" and d.get("entries"):
        d = next(iter(d["entries"]))
    heights = sorted({f["height"] for f in d.get("formats", []) if f.get("height") and f.get("vcodec") != "none"}, reverse=True)
    return jsonify(
        url=url,
        platform=platform_of(url),
        title=d.get("title") or "فيديو",
        thumbnail=d.get("thumbnail"),
        duration=d.get("duration"),
        uploader=d.get("uploader"),
        heights=heights,
    )


@app.get("/api/download")
def download():
    url = clean_url(request.args.get("url", ""))
    if not url:
        return jsonify(error="رابط غير صالح"), 400
    kind = request.args.get("kind", "video")  # video | audio
    height = request.args.get("height", "")
    tmp = tempfile.mkdtemp(prefix="dl_")

    if kind == "audio":
        fmt = "bestaudio[ext=m4a]/bestaudio/best"
    elif height.isdigit():
        fmt = f"bestvideo[height<={height}]+bestaudio/best[height<={height}]/best"
    else:
        fmt = "bestvideo+bestaudio/best"

    opts = {
        **BASE_OPTS,
        "format": fmt,
        "outtmpl": os.path.join(tmp, "%(id)s.%(ext)s"),
        "merge_output_format": "mp4",
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            d = ydl.extract_info(url, download=True)
            path = ydl.prepare_filename(d)
            if kind != "audio" and not os.path.exists(path):
                path = os.path.splitext(path)[0] + ".mp4"
    except Exception:  # noqa: BLE001
        shutil.rmtree(tmp, ignore_errors=True)
        return jsonify(error="فشل التنزيل. جرّب جودة أخرى أو تأكد أن الفيديو عام."), 422

    @after_this_request
    def cleanup(resp):
        threading.Timer(60, shutil.rmtree, args=(tmp,), kwargs={"ignore_errors": True}).start()
        return resp

    ext = os.path.splitext(path)[1] or ".mp4"
    return send_file(path, as_attachment=True, download_name=f"{platform_of(url)}_{d.get('id', 'video')}{ext}")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)))
