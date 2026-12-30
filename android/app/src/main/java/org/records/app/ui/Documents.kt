package org.records.app.ui

import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import org.records.app.*
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.UUID

@Composable
fun DocCard(d: DocRow, showUnit: Boolean, onClick: () -> Unit) = Panel(onClick = onClick) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(typeIcon(d.doc_type), null, tint = Teal, modifier = Modifier.padding(top = 2.dp))
        Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
            Text(d.title, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text("${ltr(d.ref_number)}  •  ${ltr(d.doc_date)}", color = Muted, style = MaterialTheme.typography.bodySmall)
            Text(listOfNotNull(if (showUnit) d.unit.name else null, d.issuer, d.origin?.let { "وارد من: $it" }).joinToString("  •  "), color = Muted, style = MaterialTheme.typography.bodySmall, maxLines = 2)
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Status(d.status, d.status_label)
                if (d.is_archived) Tag("مؤرشفة", Muted, Icons.Outlined.Inventory2)
                if ((d.attachments_count ?: 0) > 0) Tag("${d.attachments_count}", Muted, Icons.Outlined.AttachFile)
                d.exchange_label?.let { Tag("القسم: $it", statusColor(d.exchange_status!!)) }
            }
        }
        Text("${d.serial}", color = Muted, style = MaterialTheme.typography.labelMedium)
    }
}

/** قائمة وثائق لأي سجل مع بحث سريع وتصدير الكشف. */
@Composable
fun DocumentsScreen(s: Screen.Documents) {
    val ui = LocalUi.current
    val downloads = rememberDownloads()
    var q by rememberSaveable { mutableStateOf(s.filter["q"] ?: "") }
    var typed by rememberSaveable { mutableStateOf(s.filter["q"] ?: "") }
    var status by rememberSaveable { mutableStateOf<String?>(null) }
    var menu by remember { mutableStateOf(false) }
    LaunchedEffect(typed) { kotlinx.coroutines.delay(400); q = typed }
    val filter = s.filter + mapOf("q" to q) + if ("status" !in s.filter) mapOf("status" to (status ?: "")) else emptyMap()
    val pager = rememberPager("docs:$filter") { ui.api.get<org.records.app.Page<DocRow>>("documents", filter + ("page" to "$it")) }
    val unit = s.filter["unit"]
    val add = ui.me.unitsWith("add").filter { unit == null || it.id == unit }
    Page(s.title, {
        if (ui.me.units.any { "export" in it.perms }) {
            IconButton({ menu = true }) { Icon(Icons.Outlined.FileDownload, "تصدير الكشف") }
            DropdownMenu(menu, { menu = false }) {
                listOf("xlsx" to "تصدير Excel", "pdf" to "تصدير PDF", "docx" to "تصدير Word").forEach { (f, label) ->
                    DropdownMenuItem({ Text(label) }, { menu = false; downloads.fetch("كشف-الوثائق.$f") { ui.api.raw("GET", "documents/export", filter + ("format_type" to f)).bytes } })
                }
            }
        }
    }, fab = {
        if (add.isNotEmpty() && "archived" !in s.filter && "retention" !in s.filter) FloatingActionButton({ ui.nav.go(Screen.DocumentForm(unit = add.singleOrNull()?.id, type = s.addType)) }, containerColor = Gold, contentColor = Color.White) { Icon(Icons.Outlined.Add, "وثيقة جديدة") }
    }) {
        Column {
            Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp)) {
                Input("بحث في هذه القائمة", typed, { typed = it }, leading = Icons.Outlined.Search, trailing = if (typed.isEmpty()) null else ({ IconButton({ typed = "" }) { Icon(Icons.Outlined.Close, "مسح") } }))
                if ("status" !in s.filter) Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
                    FilterChip(status == null, { status = null }, { Text("الكل") })
                    ui.store.constants!!.doc_statuses.forEach { FilterChip(status == it.key, { status = it.key }, { Text(it.label) }) }
                }
                if (pager.total >= 0) Text("${pager.total} وثيقة", color = Muted, style = MaterialTheme.typography.bodySmall)
            }
            PagedList(pager, if (q.isEmpty()) "لا توجد وثائق في هذا السجل" else "لا توجد نتائج مطابقة", { it.id }) { DocCard(it, ui.me.units.size > 1 && unit == null) { ui.nav.go(Screen.Document(it.id)) } }
        }
    }
}

fun fileIcon(ext: String) = when (ext) {
    "pdf" -> Icons.Outlined.PictureAsPdf
    "xls", "xlsx" -> Icons.Outlined.TableChart
    "doc", "docx" -> Icons.Outlined.Description
    else -> Icons.Outlined.Image
}

@Composable
fun FileRow(f: FileRef, onClick: () -> Unit, trailing: @Composable () -> Unit = {}) =
    Row(Modifier.fillMaxWidth().clickable(onClickLabel = "معاينة", onClick = onClick).padding(vertical = 8.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
        Icon(fileIcon(f.ext), null, tint = Teal)
        Column(Modifier.weight(1f)) {
            Text(f.name, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(listOf(size(f.size), f.ocr_label).filter { it.isNotEmpty() }.joinToString("  •  "), color = Muted, style = MaterialTheme.typography.bodySmall)
        }
        trailing()
    }

private fun preview(f: FileRef, can: List<String>) = Screen.Preview("attachments/${f.id}", f.name, "attachments/${f.id}/print".takeIf { "print" in can }, "attachments/${f.id}/download".takeIf { "download" in can })

@Composable
fun DocumentScreen(id: String) {
    val ui = LocalUi.current
    val context = LocalContext.current
    val loader = rememberLoad("doc") { ui.api.get<Doc>("documents/$id") }
    var ask by remember { mutableStateOf<Ask?>(null) }
    AskDialog(ask) { ask = null }
    fun act(action: String, done: String): (String) -> Unit = { note ->
        ui.run(success = done, onError = { if (it.status == 409) loader.reload(); false }) { loader.value = ui.api.post<Doc>("documents/$id/$action", "note" to note) }
    }
    Page("تفاصيل الوثيقة", {
        val d = loader.value
        if (d != null && "print" in d.actions) IconButton({
            ui.run("جارٍ تجهيز الطباعة…") { val b = ui.api.raw("GET", "documents/$id/print").bytes; printPdf(context, "وثيقة ${d.serial}-${d.year}", b) }
        }) { Icon(Icons.Outlined.Print, "طباعة بطاقة الوثيقة") }
        if (d != null && "edit" in d.actions) IconButton({ ui.nav.go(Screen.DocumentForm(id)) }) { Icon(Icons.Outlined.Edit, "تعديل") }
    }) {
        Loaded(loader) { d ->
            Content {
                Panel {
                    Text(d.title, style = MaterialTheme.typography.headlineSmall, color = Navy)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { Status(d.status, d.status_label); if (d.is_archived) Tag("مؤرشفة", Muted, Icons.Outlined.Inventory2); Tag("إصدار ${d.version}") }
                    if (d.status_note.isNotEmpty()) Banner(d.status_note, statusColor(d.status))
                    Field2("الرقم المرجعي", ltr(d.ref_number), true)
                    Field2("الرقم التسلسلي", ltr("${d.serial} / ${d.year}"))
                    Field2("نوع الوثيقة", d.doc_type_label)
                    Field2("المكتب", d.unit.name)
                    Field2("الجهة المنشئة", d.issuer)
                    Field2("وارد من", d.origin)
                    Field2("تاريخ الوثيقة", ltr(d.doc_date))
                    Field2("تاريخ الورود", d.received_date?.let(::ltr))
                    Field2("الملخص", d.summary, true)
                    Field2("ملاحظات إدارية", d.notes, true)
                    HorizontalDivider(color = Line)
                    Field2("أدخلها", "${d.created_by}\n${time(d.created_at)}")
                    if (d.approved_by != null) Field2("اعتمدها", "${d.approved_by}\n${time(d.approved_at)}")
                    if (d.archived_by != null) Field2("أرشفها", "${d.archived_by}\n${time(d.archived_at)}")
                }
                DocActions(d, { ask = it }, ::act) {
                    ui.run(success = "حُذفت الوثيقة من السجل") { ui.api.raw("POST", "documents/$id/delete", body = ui.api.jsonBody("note" to it)); ui.nav.back() }
                }
                Panel("المرفقات (${d.attachments.size})", Icons.Outlined.AttachFile) {
                    if (d.attachments.isEmpty()) Text("لا توجد مرفقات", color = Muted)
                    d.attachments.forEach { f ->
                        FileRow(f, { ui.nav.go(preview(f, d.actions)) }) { IconButton({ ui.nav.go(Screen.FileText(f.id, f.name, "edit" in d.actions)) }) { Icon(Icons.Outlined.TextSnippet, "النص المستخرج", tint = Navy) } }
                    }
                }
                if (d.submissions.isNotEmpty()) Panel("معاملات التبادل", Icons.Outlined.SwapHoriz) {
                    d.submissions.forEach { s ->
                        Row(Modifier.fillMaxWidth().clickable { ui.nav.go(Screen.Submission(s.id)) }.padding(vertical = 8.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) { Text(ltr(s.number), style = MaterialTheme.typography.titleSmall, maxLines = 1); Text("إصدار الوثيقة ${s.source_version}  •  ${time(s.created_at)}", color = Muted, style = MaterialTheme.typography.bodySmall) }
                            Status(s.status, s.status_label)
                        }
                    }
                }
                Panel("سجل الإصدارات", Icons.Outlined.History) {
                    d.versions.forEach { v ->
                        Row(Modifier.fillMaxWidth().clickable { ui.nav.go(Screen.Version(id, v.number)) }.padding(vertical = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                            Tag("${v.number}", Navy)
                            Column { Text(v.reason.ifEmpty { "تعديل" }); Text("${v.created_by}  •  ${time(v.created_at)}", color = Muted, style = MaterialTheme.typography.bodySmall) }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DocActions(d: Doc, ask: (Ask) -> Unit, act: (String, String) -> (String) -> Unit, delete: (String) -> Unit) {
    val ui = LocalUi.current
    val can = d.actions
    val shown = can.filter { it !in listOf("edit", "print", "download") }
    if (shown.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if ("send" in can) Big("إرسال نسخة إلى القسم", Icons.Outlined.Send, color = Teal) {
            var draft by mutableStateOf(false)
            ask(Ask("إرسال نسخة إلى القسم", "تُرسل نسخة مستقلة من البيانات والمرفقات. الملاحظات الإدارية الداخلية لا تُرسل.", "تأكيد", "رسالة مرافقة (اختياري)", extra = {
                Row(Modifier.clickable { draft = !draft }, verticalAlignment = Alignment.CenterVertically) { Checkbox(draft, { draft = it }); Text("حفظ المعاملة كمسودة دون إرسال") }
            }) { note ->
                ui.run("جارٍ الإرسال…", if (draft) "حُفظت مسودة المعاملة" else "أُرسلت الوثيقة إلى القسم") {
                    val s = ui.api.post<Sub>("submissions", "document" to d.id, "cover_note" to note, "send" to !draft)
                    ui.nav.go(Screen.Submission(s.id))
                }
            })
        }
        if ("submit" in can) Big("إرسال للمراجعة", Icons.Outlined.RateReview) { act("submit", "أُرسلت الوثيقة للمراجعة")("") }
        if ("approve" in can) Big("اعتماد", Icons.Outlined.Verified, color = Good) { ask(Ask("اعتماد الوثيقة", "بعد الاعتماد يصبح التعديل والحذف مقيدين بصلاحيات خاصة", "اعتماد", "ملاحظة (اختياري)", action = act("approve", "اعتُمدت الوثيقة"))) }
        if ("return" in can) Outline("إعادة للاستكمال", Icons.Outlined.Replay, color = Warn) { ask(Ask("إعادة للاستكمال", confirm = "إعادة", note = "المطلوب استكماله", required = 3, action = act("return", "أُعيدت الوثيقة"))) }
        if ("reject" in can) Outline("رفض", Icons.Outlined.Cancel, color = Bad) { ask(Ask("رفض الوثيقة", confirm = "رفض", note = "سبب الرفض", required = 3, danger = true, action = act("reject", "رُفضت الوثيقة"))) }
        if ("archive" in can) Outline("نقل إلى الأرشيف", Icons.Outlined.Inventory2) { ask(Ask("أرشفة الوثيقة", "تُحفظ الوثيقة في الأرشيف مع بقائها مرتبطة بسجلها الأصلي", "أرشفة", action = act("archive", "أُرشفت الوثيقة"))) }
        if ("unarchive" in can) Outline("إخراج من الأرشيف", Icons.Outlined.Unarchive) { ask(Ask("إخراج من الأرشيف", confirm = "إخراج", note = "السبب", action = act("unarchive", "أُخرجت الوثيقة من الأرشيف"))) }
        if ("delete" in can) {
            val strict = d.status == "approved" || d.is_archived
            Outline("حذف", Icons.Outlined.Delete, color = Bad) {
                ask(Ask("حذف الوثيقة", if (strict) "حذف وثيقة معتمدة إجراء إداري موثق: يُسجل باسمك مع السبب، وتبقى نسخة محفوظة على الخادم." else "تُزال الوثيقة من السجل ويُسجل الإجراء باسمك.", "حذف", if (strict) "القرار الإداري وسبب الحذف" else "سبب الحذف", if (strict) 10 else 3, true, action = delete))
            }
        }
    }
}

@Composable
fun VersionScreen(s: Screen.Version) {
    val ui = LocalUi.current
    val loader = rememberLoad("v") { ui.api.get<VersionFull>("documents/${s.id}/versions/${s.number}") }
    Page("الإصدار ${s.number}") {
        Loaded(loader) { v ->
            Content {
                Banner("نسخة محفوظة للاطلاع كما كانت في ${time(v.created_at)}", Teal)
                Panel { DataFields(v.data); Field2("حفظها", v.created_by); Field2("سبب الإصدار", v.reason) }
                Panel("مرفقات هذا الإصدار", Icons.Outlined.AttachFile) {
                    if (v.attachments.isEmpty()) Text("لا توجد مرفقات", color = Muted)
                    v.attachments.forEach { f -> FileRow(f, { ui.nav.go(preview(f, emptyList())) }) }
                }
            }
        }
    }
}

@Composable
fun DataFields(d: DocData) {
    Text(d.title, style = MaterialTheme.typography.titleLarge, color = Navy)
    Field2("الرقم المرجعي", ltr(d.ref_number), true)
    Field2("نوع الوثيقة", d.doc_type_label)
    Field2("الجهة المنشئة", d.issuer)
    Field2("تاريخ الوثيقة", ltr(d.doc_date))
    Field2("تاريخ الورود", d.received_date?.let(::ltr))
    Field2("الملخص", d.summary, true)
    Field2("ملاحظات إدارية", d.notes, true)
}

/** معاينة صور الصفحات من الخادم مع تكبير بالأصابع. */
@Composable
fun PreviewScreen(s: Screen.Preview) {
    val ui = LocalUi.current
    val context = LocalContext.current
    val downloads = rememberDownloads()
    val count = rememberLoad("count") { ui.api.get<PageCount>("${s.path}/pages") }
    var page by rememberSaveable { mutableIntStateOf(1) }
    Page(s.name, {
        s.print?.let { p -> IconButton({ ui.run("جارٍ تجهيز الطباعة…") { val b = ui.api.raw("GET", p).bytes; printPdf(context, s.name, b) } }) { Icon(Icons.Outlined.Print, "طباعة") } }
        s.download?.let { p -> IconButton({ downloads.fetch(s.name) { ui.api.raw("GET", p).bytes } }) { Icon(Icons.Outlined.FileDownload, "تنزيل") } }
    }, bottom = {
        val n = count.value?.pages ?: 0
        if (n > 1) Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(8.dp), Arrangement.Center, Alignment.CenterVertically) {
            IconButton({ page-- }, enabled = page > 1) { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, "الصفحة السابقة") }
            Text("صفحة $page من $n", Modifier.padding(horizontal = 16.dp))
            IconButton({ page++ }, enabled = page < n) { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, "الصفحة التالية") }
        }
    }) {
        val c = count.value
        if (c == null) Loaded(count) {}
        else key(page) {
            val image = rememberLoad("p$page") {
                val b = ui.api.raw("GET", "${s.path}/pages/$page").bytes
                withContext(Dispatchers.Default) { BitmapFactory.decodeByteArray(b, 0, b.size) } ?: throw ApiException("تعذر عرض الصفحة", 1)
            }
            var scale by remember { mutableFloatStateOf(1f) }
            var shift by remember { mutableStateOf(Offset.Zero) }
            image.value?.let {
                Image(it.asImageBitmap(), "الصفحة $page", Modifier.fillMaxSize().clipToBounds().pointerInput(Unit) {
                    detectTransformGestures { _, pan, zoom, _ -> scale = (scale * zoom).coerceIn(1f, 6f); shift = if (scale == 1f) Offset.Zero else shift + pan }
                }.graphicsLayer(scale, scale, translationX = shift.x, translationY = shift.y).padding(8.dp))
            } ?: image.error?.let { e -> ErrorBox(e) { image.reload() } } ?: Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
        }
    }
}

@Composable
fun FileTextScreen(s: Screen.FileText) {
    val ui = LocalUi.current
    val loader = rememberLoad("t") { ui.api.get<FileRef>("attachments/${s.id}") }
    var text by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(loader.value) { if (text == null) text = loader.value?.text }
    Page("النص المستخرج") {
        Loaded(loader) { f ->
            Content {
                Text(s.name, style = MaterialTheme.typography.titleMedium)
                Tag(f.ocr_label, if (f.ocr_status == "reviewed") Good else Warn)
                Banner("يُستخدم هذا النص للبحث فقط، والاستخراج الآلي قد يخطئ. راجعه وصحّحه، ويبقى الملف الأصلي كما هو")
                Input("النص", text ?: "", { text = it }, lines = 12, enabled = s.editable)
                if (s.editable) Big("حفظ النص بعد المراجعة", Icons.Outlined.Check, Modifier.fillMaxWidth()) {
                    ui.run(success = "حُفظ النص") { loader.value = ui.api.send<FileRef>("PATCH", "attachments/${s.id}", "text" to text) }
                }
            }
        }
    }
}

private val filesSaver = listSaver<MutableList<FileRef>, String>({ l -> l.map { Json.encodeToString(it) } }, { l -> l.map { Json.decodeFromString<FileRef>(it) }.toMutableStateList() })

@Composable
fun DocumentFormScreen(s: Screen.DocumentForm) {
    val ui = LocalUi.current
    val original = if (s.id == null) null else rememberLoad("doc") { ui.api.get<Doc>("documents/${s.id}") }
    val title = if (s.id == null) "وثيقة جديدة" else "تعديل الوثيقة"
    if (original != null && original.value == null) return Page(title) { Loaded(original) {} }
    // نسخة البداية ثابتة حتى لو أُعيد التحميل، فيكتشف الخادم أي تعارض
    val entry = LocalEntry.current
    val doc = original?.let { entry.cache.getOrPut("base") { it.value!! } as Doc }
    DocumentForm(title, s, doc)
}

@Composable
private fun DocumentForm(title: String, s: Screen.DocumentForm, doc: Doc?) {
    val ui = LocalUi.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val units = ui.me.unitsWith("add")
    // المعرف يُولَّد في الجهاز مرة واحدة: إعادة المحاولة بعد انقطاع لا تنشئ وثيقة ثانية
    val id = rememberSaveable { doc?.id ?: UUID.randomUUID().toString() }
    val baseVersion = rememberSaveable { doc?.version ?: 0 }
    var unit by rememberSaveable { mutableStateOf(doc?.unit?.id ?: s.unit ?: units.singleOrNull()?.id) }
    var type by rememberSaveable { mutableStateOf(doc?.doc_type ?: s.type) }
    var ref by rememberSaveable { mutableStateOf(doc?.ref_number ?: "") }
    var name by rememberSaveable { mutableStateOf(doc?.title ?: "") }
    var issuer by rememberSaveable { mutableStateOf(doc?.issuer ?: "") }
    var date by rememberSaveable { mutableStateOf(doc?.doc_date ?: LocalDate.now().toString()) }
    var received by rememberSaveable { mutableStateOf(doc?.received_date ?: "") }
    var summary by rememberSaveable { mutableStateOf(doc?.summary ?: "") }
    var notes by rememberSaveable { mutableStateOf(doc?.notes ?: "") }
    var reason by rememberSaveable { mutableStateOf("") }
    val files = rememberSaveable(saver = filesSaver) { (doc?.attachments ?: emptyList()).toMutableStateList() }
    val uploading = remember { mutableStateMapOf<String, Float>() }
    var errors by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var duplicate by remember { mutableStateOf<FileRef?>(null) }
    var leaving by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }
    val dirty = !saved && (name.isNotEmpty() || files.isNotEmpty() || summary.isNotEmpty()) &&
        (doc == null || name != doc.title || ref != doc.ref_number || issuer != doc.issuer || date != doc.doc_date || received != (doc.received_date ?: "") || summary != doc.summary || notes != doc.notes || files.map { it.id } != doc.attachments.map { it.id })
    BackHandler(dirty) { leaving = true }
    if (leaving) AskDialog(Ask("مغادرة دون حفظ؟", "البيانات التي أدخلتها لم تُحفظ على الخادم وستفقدها.", "مغادرة", danger = true) { ui.nav.back() }) { leaving = false }
    duplicate?.let { f ->
        AlertDialog({}, title = { Text("ملف مطابق موجود سابقاً") },
            text = { Text("الملف «${f.name}» محفوظ حرفياً ضمن:\n" + f.duplicates.joinToString("\n") { "• ${it.title} (${ltr(it.ref_number)})" } + "\n\nهل تريد إرفاقه رغم ذلك؟") },
            confirmButton = { TextButton({ duplicate = null }) { Text("إرفاقه") } },
            dismissButton = { TextButton({ files.remove(f); duplicate = null; scope.launch { runCatching { ui.api.raw("DELETE", "attachments/${f.id}") } } }) { Text("إزالته") } })
    }

    fun upload(uri: Uri) {
        scope.launch {
            var label = "ملف"
            try {
                val u = withContext(Dispatchers.IO) { readable(context, uri) }
                label = u.name
                val limit = ui.store.constants!!.max_upload_mb
                if (u.size > limit * 1048576L) throw ApiException("حجم «${u.name}» يتجاوز $limit م.ب", 400)
                uploading[label] = 0f
                val f = ui.api.upload<FileRef>("attachments", u) { p -> scope.launch { if (label in uploading) uploading[label] = p } }
                files += f
                if (f.duplicates.isNotEmpty()) duplicate = f
            } catch (e: ApiException) {
                ui.message("لم يُرفع «$label»: ${e.message}", true)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                ui.message("تعذرت قراءة الملف من الجهاز", true)
            } finally { uploading.remove(label) }
        }
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { it.forEach(::upload) }
    var photo by rememberSaveable { mutableStateOf<Uri?>(null) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok -> if (ok) photo?.let(::upload) }

    fun save(status: String?, done: String) {
        val e = buildMap {
            if (unit == null) put("unit", "اختر المكتب")
            if (type == null) put("doc_type", "اختر نوع الوثيقة")
            if (name.isBlank()) put("title", "عنوان الوثيقة مطلوب")
            if (issuer.isBlank()) put("issuer", "الجهة المنشئة مطلوبة")
        }
        errors = e
        if (e.isNotEmpty()) { ui.message("أكمل الحقول المطلوبة", true); return }
        if (uploading.isNotEmpty()) { ui.message("انتظر اكتمال رفع المرفقات", true); return }
        val data = arrayOf<Pair<String, Any?>>("doc_type" to type, "ref_number" to ref, "title" to name, "issuer" to issuer, "doc_date" to date,
            "received_date" to received.ifEmpty { null }, "summary" to summary, "notes" to notes, "attachments" to files.map { it.id })
        ui.run("جارٍ الحفظ على الخادم…", done, {
            errors = it.error.fields + if (it.code == "duplicate_ref") mapOf("ref_number" to it.message!!) else emptyMap()
            false
        }) {
            if (doc == null) ui.api.post<Doc>("documents", *data, "id" to id, "unit" to unit, "status" to status)
            else ui.api.send<Doc>("PATCH", "documents/$id", *data, "base_version" to baseVersion, "reason" to reason)
            saved = true
            if (doc == null) ui.nav.replace(Screen.Document(id)) else ui.nav.back()
        }
    }

    Page(title) {
        Content {
            Panel("بيانات الوثيقة", Icons.Outlined.Description) {
                if (doc == null && units.size > 1) Select("المكتب", units.map { Choice(it.id, it.name) }, unit, { unit = it }, error = errors["unit"])
                Select("نوع الوثيقة (السجل)", ui.store.constants!!.doc_types, type, { type = it }, error = errors["doc_type"], enabled = doc == null)
                Input("عنوان الوثيقة *", name, { name = it }, error = errors["title"])
                Input("الجهة المنشئة *", issuer, { issuer = it }, error = errors["issuer"])
                Input("الرقم المرجعي", ref, { ref = it }, error = errors["ref_number"], hint = if (doc == null) "اتركه فارغاً ليُنشئه النظام تلقائياً" else null)
                DateInput("تاريخ الوثيقة *", date, { date = it }, error = errors["doc_date"])
                DateInput("تاريخ الورود", received, { received = it }, error = errors["received_date"], optional = true)
                Input("ملخص أو وصف", summary, { summary = it }, lines = 3, error = errors["summary"])
                Input("ملاحظات إدارية", notes, { notes = it }, lines = 2, hint = if (ui.me.district) "داخلية: لا تُرسل إلى القسم" else null)
                if (doc != null) Input("سبب التعديل", reason, { reason = it }, hint = "يظهر في سجل الإصدارات")
            }
            Panel("المرفقات (${files.size})", Icons.Outlined.AttachFile) {
                errors["attachments"]?.let { Banner(it, Bad) }
                files.forEach { f -> FileRow(f, { ui.nav.go(preview(f, emptyList())) }) { IconButton({ files.remove(f) }) { Icon(Icons.Outlined.Close, "إزالة ${f.name}", tint = Bad) } } }
                uploading.forEach { (n, p) -> Column { Text("جارٍ رفع $n", style = MaterialTheme.typography.bodySmall); LinearProgressIndicator({ p }, Modifier.fillMaxWidth()) } }
                if (files.isNotEmpty()) Text("اضغط على الملف لمعاينته قبل الحفظ", color = Muted, style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Outline("إرفاق ملف", Icons.Outlined.UploadFile, Modifier.weight(1f)) { pick.launch(UPLOAD_TYPES) }
                    Outline("تصوير", Icons.Outlined.PhotoCamera, Modifier.weight(1f)) {
                        val f = tempFile(context, "صورة-${LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss", java.util.Locale.ENGLISH))}.jpg")
                        try { photo = shareUri(context, f); camera.launch(photo!!) } catch (e: android.content.ActivityNotFoundException) { ui.message("لا يوجد تطبيق كاميرا على الجهاز", true) }
                    }
                }
                Text("الأنواع المقبولة: PDF وWord وExcel والصور، حتى ${ui.store.constants!!.max_upload_mb} م.ب للملف", color = Muted, style = MaterialTheme.typography.bodySmall)
            }
            if (doc == null) {
                Big("حفظ في السجل", Icons.Outlined.Save, Modifier.fillMaxWidth()) { save("under_review", "حُفظت الوثيقة في السجل") }
                if (ui.me.units.any { it.id == unit && "approve" in it.perms }) Big("حفظ واعتماد", Icons.Outlined.Verified, Modifier.fillMaxWidth(), color = Good) { save("approved", "حُفظت الوثيقة واعتُمدت") }
                Outline("حفظ كمسودة", Icons.Outlined.EditNote, Modifier.fillMaxWidth()) { save("draft", "حُفظت المسودة") }
            } else Big("حفظ التعديلات كإصدار جديد", Icons.Outlined.Save, Modifier.fillMaxWidth()) { save(null, "حُفظت التعديلات") }
        }
    }
}

@Composable
fun ArchiveScreen() {
    val ui = LocalUi.current
    val loader = rememberLoad("arch") { ui.api.get<ArchiveInfo>("archive") }
    Page(if (ui.me.district) "الأرشيف" else "الأرشيف المركزي", { IconButton({ ui.nav.go(Screen.Search) }) { Icon(Icons.Outlined.Search, "بحث") } }) {
        Loaded(loader) { a ->
            Content(1000.dp) {
                fun open(title: String, vararg f: Pair<String, String>) = ui.nav.go(Screen.Documents(title, mapOf("archived" to "1", *f)))
                StatCard("وثيقة مؤرشفة – عرض الكل", a.total, Icons.Outlined.Inventory2, Modifier.fillMaxWidth()) { open("الأرشيف") }
                if (a.retention_due > 0) Banner("${a.retention_due} وثيقة تجاوزت مدة الاحتفاظ (${a.retention_years} سنة) وتنتظر قراراً إدارياً. لا يُحذف شيء تلقائياً", onClick = { ui.nav.go(Screen.Documents("تجاوزت مدة الاحتفاظ", mapOf("retention" to "1"))) })
                if (a.total == 0) Empty("الأرشيف فارغ. تُؤرشف الوثائق المعتمدة من صفحة الوثيقة")
                listOf(Triple("حسب السنة", a.years, "year"), Triple("حسب النوع", a.types, "doc_type"), Triple("حسب المكتب", a.units, "unit"), Triple("حسب الناحية المرسلة", a.districts, "district")).forEach { (title, groups, key) ->
                    if (groups.isNotEmpty()) Panel(title, Icons.Outlined.Folder) { HBars(groups.map { Point(it.label, it.count, it.key) }) { p -> open("الأرشيف – ${p.label}", key to p.key) } }
                }
            }
        }
    }
}

@Composable
fun SearchScreen() {
    val ui = LocalUi.current
    val c = ui.store.constants!!
    var q by rememberSaveable { mutableStateOf("") }
    var ref by rememberSaveable { mutableStateOf("") }
    var issuer by rememberSaveable { mutableStateOf("") }
    var type by rememberSaveable { mutableStateOf<String?>(null) }
    var status by rememberSaveable { mutableStateOf<String?>(null) }
    var unit by rememberSaveable { mutableStateOf<String?>(null) }
    var district by rememberSaveable { mutableStateOf<String?>(null) }
    var year by rememberSaveable { mutableStateOf("") }
    var from by rememberSaveable { mutableStateOf("") }
    var to by rememberSaveable { mutableStateOf("") }
    var rfrom by rememberSaveable { mutableStateOf("") }
    var rto by rememberSaveable { mutableStateOf("") }
    var inFiles by rememberSaveable { mutableStateOf(true) }
    var more by rememberSaveable { mutableStateOf(false) }
    val districts = if (ui.me.district) null else rememberLoad("units") { ui.api.get<Items<UnitRef>>("units") }
    Page("البحث") {
        Content {
            Panel {
                Input("كلمات البحث", q, { q = it }, leading = Icons.Outlined.Search, hint = "العنوان أو الملخص أو الجهة أو الرقم المرجعي")
                Row(Modifier.fillMaxWidth().clickable { inFiles = !inFiles }, verticalAlignment = Alignment.CenterVertically) { Checkbox(inFiles, { inFiles = it }); Text("البحث داخل نصوص المرفقات أيضاً") }
                Input("الرقم المرجعي", ref, { ref = it })
                Select("نوع الوثيقة", c.doc_types, type, { type = it }, none = "كل الأنواع")
                if (ui.me.units.size > 1) Select("المكتب", ui.me.units.map { Choice(it.id, it.name) }, unit, { unit = it }, none = "كل المكاتب")
                val ds = districts?.value?.items?.filter { it.kind == "district" }.orEmpty()
                if (ds.isNotEmpty()) Select("الناحية المرسلة", ds.map { Choice(it.id, it.name) }, district, { district = it }, none = "الكل")
                TextButton({ more = !more }) { Icon(if (more) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, null); Text(if (more) "إخفاء الخيارات الإضافية" else "خيارات إضافية") }
                if (more) {
                    Input("الجهة المنشئة", issuer, { issuer = it })
                    Select("الحالة", c.doc_statuses, status, { status = it }, none = "كل الحالات")
                    Input("سنة الوثيقة", year, { year = it.take(4) }, keyboard = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { DateInput("تاريخ الوثيقة من", from, { from = it }, Modifier.weight(1f), optional = true); DateInput("إلى", to, { to = it }, Modifier.weight(1f), optional = true) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { DateInput("تاريخ الورود من", rfrom, { rfrom = it }, Modifier.weight(1f), optional = true); DateInput("إلى", rto, { rto = it }, Modifier.weight(1f), optional = true) }
                }
            }
            Big("بحث", Icons.Outlined.Search, Modifier.fillMaxWidth()) {
                val f = mapOf("q" to q, "ref" to ref, "doc_type" to type, "unit" to unit, "district" to district, "issuer" to issuer, "status" to status, "year" to year, "date_from" to from, "date_to" to to, "received_from" to rfrom, "received_to" to rto)
                    .filterValues { !it.isNullOrBlank() }.mapValues { it.value!! } + ("in_files" to if (inFiles) "1" else "0")
                ui.nav.go(Screen.Documents("نتائج البحث", f))
            }
        }
    }
}
