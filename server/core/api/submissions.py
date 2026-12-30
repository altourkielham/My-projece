from django.db.models import Count, Q
from django.http import Http404
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from .. import constants as c, files, services
from ..models import Document, Submission, SubmissionFile
from ..textutil import digits
from .account import unit_data
from .base import View, file_response, paginate


def sub_row(s):
    return {"id": str(s.id), "number": s.number, "title": s.title, "ref_number": s.ref_number, "doc_type": s.doc_type,
            "doc_type_label": c.DOC_TYPE_LABELS[s.doc_type], "district": unit_data(s.district), "status": s.status,
            "status_label": c.SUB_STATUS_LABELS[s.status], "revision": s.revision, "source_version": s.source_version,
            "created_by": s.created_by_name, "created_at": s.created_at, "sent_at": s.sent_at, "decided_at": s.decided_at,
            "reviewer": s.reviewer_name, "via_package": s.via_package, "exported_at": s.exported_at}


def sub_full(access, s):
    section = not access.is_district
    out = {
        **sub_row(s), "data": s.data, "cover_note": s.cover_note, "decision_note": s.decision_note,
        "section_ref": s.section_ref,
        "files": [{"id": str(f.id), "name": f.name, "ext": f.ext, "size": f.size} for f in s.files.all()],
        "events": [{"action": e.action, "status": e.status, "status_label": c.SUB_STATUS_LABELS.get(e.status, ""), "note": e.note,
                    "user": e.user_name, "side": e.side, "at": e.at} for e in s.events.all()],
        "source_document_id": None if section else str(s.source_document_id),
        "section_document_id": None, "previous_ref": None, "target_units": [], "actions": [],
    }
    if section:
        doc = Document.objects.select_related("unit").filter(
            origin_document_id=s.source_document_id, is_deleted=False, unit__in=access.units_with("view")).first()
        if doc:
            out["section_document_id"] = str(doc.id)
            if s.status in services.OPEN:
                out["previous_ref"] = f"{doc.unit.name} – {doc.ref_number} (إصدار {doc.version})"
        if s.status in services.OPEN:
            out["actions"] = (["start"] if s.status != c.REVIEW else []) + ["approve", "return", "reject"]
            from ..models import Unit
            ok = set(access.units_with("add")) & set(access.units_with("approve"))
            out["target_units"] = [unit_data(u) for u in Unit.objects.filter(id__in=ok)]
    elif s.status == c.DRAFT and access.has("send"):
        out["actions"] = ["send"]
    if s.status != c.DRAFT and access.has("review" if section else "send"):
        out["actions"].append("comment")
    return out


def visible(access):
    if not access.submission_scope:
        raise PermissionDenied("لا تملك صلاحية الاطلاع على معاملات النواحي")
    qs = Submission.objects.select_related("district")
    return qs.filter(district=access.user.unit) if access.is_district else qs.exclude(status=c.DRAFT)


def get_sub(access, pk):
    s = visible(access).filter(pk=pk).first()
    if not s:
        raise Http404
    return s


class Submissions(View):
    def get(self, request):
        qs, p = visible(request.access), request.query_params
        if not request.access.is_district:
            services.mark_arrived(request.user)
        counts = {r["status"]: r["n"] for r in qs.values("status").order_by().annotate(n=Count("id"))}
        if p.get("status"):
            qs = qs.filter(status__in=p["status"].split(","))
        if p.get("district"):
            qs = qs.filter(district=services.get_unit(p["district"]))
        if p.get("q"):
            q = digits(p["q"]).strip()
            qs = qs.filter(Q(number__icontains=q) | Q(title__icontains=p["q"].strip()) | Q(ref_number__icontains=q))
        r = paginate(request, qs, sub_row)
        r.data["counts"] = counts
        return r

    def post(self, request):
        s = services.create_submission(request, request.data.get("document"), str(request.data.get("cover_note", "")).strip(),
                                       bool(request.data.get("send", True)))
        return Response(sub_full(request.access, s), status=201)


class SubmissionDetail(View):
    def get(self, request, pk):
        s = get_sub(request.access, pk)
        if s.status == c.SENT and not request.access.is_district:
            services.mark_arrived(request.user)
            s.refresh_from_db()
        return Response(sub_full(request.access, s))


class SubmissionAction(View):
    def post(self, request, pk, action):
        get_sub(request.access, pk)
        note = str(request.data.get("note", "")).strip()
        if action == "send":
            services.send_submission(request, pk)
        elif action == "comment":
            services.comment_submission(request, pk, note)
        else:
            unit = services.get_unit(request.data["unit"]) if request.data.get("unit") else None
            services.review_submission(request, pk, action, note, unit)
        return Response(sub_full(request.access, get_sub(request.access, pk)))


def get_file(request, pk):
    visible(request.access)
    f = SubmissionFile.objects.select_related("submission").filter(pk=pk).first()
    if not f:
        raise Http404
    get_sub(request.access, f.submission_id)
    return f


class SubmissionPages(View):
    def get(self, request, pk):
        return Response({"pages": files.page_count(get_file(request, pk))})


class SubmissionPage(View):
    def get(self, request, pk, number):
        path = files.page_image(get_file(request, pk), number)
        return file_response(path.read_bytes(), f"{number}.jpg", "image/jpeg", inline=True)


class SubmissionDownload(View):
    def get(self, request, pk):
        f = get_file(request, pk)
        request.access.require("download")
        scope = str(request.user.unit_id) if request.access.is_district else "section"
        services.audit(request, "submission.download", f"{f.submission.number} — {f.name}", f.submission, scope)
        return file_response(files.full_path(f.path).read_bytes(), f.name, files.MIME[f.ext])
