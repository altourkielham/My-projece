from django.http import HttpResponse, JsonResponse
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import DataError
from django.http import Http404
from rest_framework import exceptions as ex
from rest_framework.response import Response
from rest_framework.views import APIView, exception_handler as drf_handler, set_rollback

from ..files import FileError

MESSAGES = {
    ex.NotAuthenticated: "يلزم تسجيل الدخول",
    ex.MethodNotAllowed: "العملية غير متاحة",
    ex.ParseError: "تعذر فهم البيانات المرسلة",
    ex.UnsupportedMediaType: "صيغة البيانات غير مدعومة",
}


def _first(detail):
    while isinstance(detail, (list, dict)):
        detail = next(iter(detail.values() if isinstance(detail, dict) else detail), "بيانات غير صالحة")
    return str(detail)


def exception_handler(exc, context):
    if isinstance(exc, FileError):
        exc = ex.ValidationError({"file": str(exc)})
    if isinstance(exc, (DataError, DjangoValidationError)):
        set_rollback()
        exc = ex.ValidationError({"detail": "قيمة غير صالحة"})
    response = drf_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, Http404):
        message, code = "العنصر غير موجود أو لا تملك صلاحية الاطلاع عليه", "not_found"
    else:
        message = MESSAGES.get(type(exc)) or _first(exc.detail)
        code = exc.get_codes() if isinstance(exc.get_codes(), str) else "invalid"
    body = {"message": message, "code": code, **getattr(exc, "extra", {})}
    if isinstance(exc, ex.ValidationError) and isinstance(exc.detail, dict):
        body["fields"] = {k: _first(v) for k, v in exc.detail.items()}
    response.data = body
    return response


def json_404(request, exception=None):
    return JsonResponse({"message": "المسار غير موجود", "code": "not_found"}, status=404)


def json_500(request):
    return JsonResponse({"message": "حدث خطأ في الخادم. لم تُحفظ العملية", "code": "server_error"}, status=500)


class View(APIView):
    """كل الواجهات ترث من هنا: مصادقة إلزامية ونطاق RLS مثبت."""


def paginate(request, qs, serialize, size=30):
    try:
        page = max(int(request.query_params.get("page", 1)), 1)
    except ValueError:
        page = 1
    total = qs.count()
    items = list(qs[(page - 1) * size:page * size])
    return Response({"total": total, "page": page, "pages": max((total + size - 1) // size, 1),
                     "items": [serialize(x) for x in items]})


def file_response(content, name, mime, inline=False):
    from urllib.parse import quote
    r = HttpResponse(content, content_type=mime)
    r["Content-Disposition"] = f"{'inline' if inline else 'attachment'}; filename*=UTF-8''{quote(name)}"
    r["Cache-Control"] = "no-store"
    return r
