"""الإحصائيات: كلها محسوبة لحظياً من السجلات الأصلية وضمن نطاق المستخدم."""
from datetime import date, timedelta

from django.db.models import Count, F, Q
from django.db.models.functions import TruncDate, TruncMonth
from django.utils import timezone

from . import constants as c
from .models import Document, Submission, Unit
from .render import Report, Table

PERIODS = {"daily": "يومية", "weekly": "أسبوعية", "monthly": "شهرية", "yearly": "سنوية", "custom": "فترة محددة"}


def visible_documents(access, perm="view"):
    return Document.objects.filter(unit_id__in=access.units_with(perm), is_deleted=False)


def period_range(period, anchor, start=None, end=None):
    if period == "daily":
        return anchor, anchor
    if period == "weekly":  # الأسبوع يبدأ يوم الأحد
        first = anchor - timedelta(days=(anchor.weekday() + 1) % 7)
        return first, first + timedelta(days=6)
    if period == "monthly":
        first = anchor.replace(day=1)
        return first, (first + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    if period == "yearly":
        return date(anchor.year, 1, 1), date(anchor.year, 12, 31)
    return start, end


def previous_range(period, start, end):
    if period in ("daily", "weekly", "monthly", "yearly"):
        return period_range(period, start - timedelta(days=1))
    return start - (end - start) - timedelta(days=1), start - timedelta(days=1)


STATUS_AGG = {
    "total": Count("id"),
    "approved": Count("id", filter=Q(status=c.APPROVED)),
    "under_review": Count("id", filter=Q(status=c.REVIEW)),
    "returned": Count("id", filter=Q(status=c.RETURNED)),
    "rejected": Count("id", filter=Q(status=c.REJECTED)),
    "draft": Count("id", filter=Q(status=c.DRAFT)),
    "archived": Count("id", filter=Q(is_archived=True)),
}
AGG_LABELS = [("total", "الإجمالي"), ("approved", "معتمدة"), ("under_review", "قيد المراجعة"),
              ("returned", "معادة"), ("rejected", "مرفوضة"), ("draft", "مسودات"), ("archived", "مؤرشفة")]


def _series(qs, field, start, end):
    """سلسلة زمنية كاملة (الأيام أو الأشهر الخالية تظهر بصفر)."""
    is_dt = field == "created_at"
    if (end - start).days <= 31:
        daily = qs.annotate(b=TruncDate(field) if is_dt else F(field))
        rows = {r["b"]: r["n"] for r in daily.values("b").order_by("b").annotate(n=Count("id"))}
        days = (start + timedelta(days=i) for i in range((end - start).days + 1))
        return [{"label": f"{d.day}/{d.month}", "value": rows.get(d, 0)} for d in days]
    rows = {}
    for r in qs.annotate(b=TruncMonth(field)).values("b").order_by("b").annotate(n=Count("id")):
        b = timezone.localtime(r["b"]) if is_dt else r["b"]
        rows[(b.year, b.month)] = r["n"]
    out, y, m = [], start.year, start.month
    while (y, m) <= (end.year, end.month) and len(out) < 240:
        out.append({"label": f"{m}/{y}", "value": rows.get((y, m), 0)})
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)
    return out


def dashboard(access):
    qs = visible_documents(access)
    today = timezone.localdate()
    totals = qs.aggregate(**STATUS_AGG)
    types = {r["doc_type"]: r["n"] for r in qs.values("doc_type").order_by().annotate(n=Count("id"))}
    subs = {r["status"]: r["n"] for r in Submission.objects.values("status").order_by().annotate(n=Count("id"))}
    # أول يوم من الشهر قبل 11 شهراً، فتشمل السلسلة 12 شهراً تماماً
    year_start = date(today.year - (today.month < 12), today.month % 12 + 1, 1)
    recent = today - timedelta(days=29)
    return {
        "totals": totals,
        "types": [{"key": k, "label": label, "value": types.get(k, 0)} for k, label in c.DOC_TYPES],
        "submissions": {
            "enabled": bool(access.submission_scope),
            "new": subs.get(c.SENT, 0) + subs.get(c.ARRIVED, 0),
            "under_review": subs.get(c.REVIEW, 0), "returned": subs.get(c.RETURNED, 0),
            "approved": subs.get(c.APPROVED, 0), "rejected": subs.get(c.REJECTED, 0),
        },
        "monthly": _series(qs.filter(created_at__date__gte=year_start), "created_at", year_start, today),
        "daily": _series(qs.filter(created_at__date__gte=recent), "created_at", recent, today),
    }


def build(access, period, start, end, unit=None, district=None, doc_type=None, basis="entry", compare=False):
    field = "created_at" if basis == "entry" else "doc_date"
    lookup = "created_at__date" if basis == "entry" else "doc_date"
    base = visible_documents(access)
    if unit:
        base = base.filter(unit=unit)
    if district:
        base = base.filter(Q(origin_unit=district) | Q(unit=district))
    if doc_type:
        base = base.filter(doc_type=doc_type)

    def within(qs, a, b):
        return qs.filter(**{f"{lookup}__gte": a, f"{lookup}__lte": b})

    qs = within(base, start, end)
    totals = qs.aggregate(**STATUS_AGG)

    def grouped(key, labels, keep_zero):
        found = {r[key]: r for r in qs.values(key).order_by().annotate(**STATUS_AGG)}
        zero = dict.fromkeys(STATUS_AGG, 0)
        return [{"key": str(k), "label": label, **{x: found.get(k, zero)[x] for x in STATUS_AGG}}
                for k, label in labels if keep_zero or k in found]

    names = {u.id: u.name for u in Unit.objects.all()}
    types = [(k, v) for k, v in c.DOC_TYPES if not doc_type or k == doc_type]
    result = {
        "period": period, "period_label": PERIODS[period], "from": start.isoformat(), "to": end.isoformat(),
        "entity": (unit or district).name if (unit or district) else
                  (access.user.unit.name if access.user.unit.kind != c.SECTION else "القسم الداخلي – جميع المكاتب"),
        "doc_type_label": c.DOC_TYPE_LABELS.get(doc_type, "جميع الأنواع"),
        "basis_label": "تاريخ الإدخال" if basis == "entry" else "تاريخ الوثيقة",
        "totals": totals,
        "by_type": grouped("doc_type", types, True),
        "by_unit": grouped("unit", list(names.items()), False),
        "by_origin": grouped("origin_unit", list(names.items()), False),
        "series": _series(qs, field, start, end),
        "submissions": [], "comparison": None,
    }
    if access.submission_scope and (not unit or access.is_district):
        subs = Submission.objects.exclude(status=c.DRAFT).filter(sent_at__date__gte=start, sent_at__date__lte=end)
        if district:
            subs = subs.filter(district=district)
        if doc_type:
            subs = subs.filter(doc_type=doc_type)
        for r in subs.values("district").order_by("district__order").annotate(
                total=Count("id"), pending=Count("id", filter=Q(status__in=[c.SENT, c.ARRIVED, c.REVIEW])),
                approved=Count("id", filter=Q(status=c.APPROVED)), returned=Count("id", filter=Q(status=c.RETURNED)),
                rejected=Count("id", filter=Q(status=c.REJECTED))):
            result["submissions"].append({**r, "district": str(r["district"]), "label": names[r["district"]]})
    if compare:
        a, b = previous_range(period, start, end)
        prev = within(base, a, b).aggregate(**STATUS_AGG)
        result["comparison"] = {
            "from": a.isoformat(), "to": b.isoformat(),
            "rows": [{"label": label, "current": totals[k], "previous": prev[k], "change": totals[k] - prev[k],
                      "percent": round((totals[k] - prev[k]) * 100 / prev[k]) if prev[k] else None}
                     for k, label in AGG_LABELS]}
    return result


def ltr(text):
    """عزل الاتجاه كي لا ينقلب ترتيب التاريخ داخل جملة عربية."""
    return f"\u2066{text}\u2069"


def to_report(r):
    head = [label for _, label in AGG_LABELS]

    def rows(items):
        return [[i["label"], *[i[k] for k, _ in AGG_LABELS]] for i in items]
    t = r["totals"]
    out = Report(f"تقرير إحصائي – {r['period_label']}", [
        ("اسم الجهة", r["entity"]), ("الفترة", f"من {ltr(r['from'])} إلى {ltr(r['to'])}"), ("نوع الوثائق", r["doc_type_label"]),
        ("أساس الاحتساب", r["basis_label"]), ("إجمالي الوثائق", t["total"]), ("المعتمدة", t["approved"]),
        ("قيد المراجعة", t["under_review"]), ("المعادة للاستكمال", t["returned"]),
        ("تاريخ إصدار التقرير", ltr(timezone.localtime().strftime("%Y-%m-%d %H:%M")))], landscape=True)
    out.tables.append(Table("التفصيل حسب النوع", ["نوع الوثيقة", *head], rows(r["by_type"])))
    out.tables.append(Table("التفصيل حسب المكتب", ["المكتب", *head], rows(r["by_unit"])))
    if r["by_origin"]:
        out.tables.append(Table("الوثائق المعتمدة الواردة من النواحي", ["الناحية", *head], rows(r["by_origin"])))
    if r["submissions"]:
        out.tables.append(Table("معاملات النواحي", ["الناحية", "الإجمالي", "قيد الإجراء", "معتمدة", "معادة", "مرفوضة"],
                                [[s["label"], s["total"], s["pending"], s["approved"], s["returned"], s["rejected"]]
                                 for s in r["submissions"]]))
    if r["comparison"]:
        cmp = r["comparison"]
        out.tables.append(Table(f"مقارنة بالفترة السابقة (من {ltr(cmp['from'])} إلى {ltr(cmp['to'])})",
                                ["البند", "الفترة الحالية", "الفترة السابقة", "الفرق", "نسبة التغير"],
                                [[x["label"], x["current"], x["previous"], x["change"],
                                  "—" if x["percent"] is None else f"{x['percent']}%"] for x in cmp["rows"]]))
    out.tables.append(Table("حركة الوثائق", ["الفترة", "عدد الوثائق"], [[s["label"], s["value"]] for s in r["series"]]))
    return out
