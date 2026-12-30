from django.urls import include, path

urlpatterns = [path("api/", include("core.urls"))]
handler404 = "core.api.base.json_404"
handler500 = "core.api.base.json_500"
