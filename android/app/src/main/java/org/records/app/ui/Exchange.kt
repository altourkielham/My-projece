package org.records.app.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.records.app.*

@Composable
fun SubmissionsScreen(s: Screen.Submissions) {
    val ui = LocalUi.current
    var status by rememberSaveable { mutableStateOf(s.status) }
    var q by rememberSaveable { mutableStateOf("") }
    var typed by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(typed) { kotlinx.coroutines.delay(400); q = typed }
    val pager = rememberPager("subs:$status:$q") { ui.api.get<org.records.app.Page<SubRow>>("submissions", mapOf("status" to status, "q" to q, "page" to "$it")) }
    Page(if (ui.me.district) "المعاملات المرسلة إلى القسم" else "صندوق وارد النواحي") {
        Column {
            Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp)) {
                Input("بحث برقم المعاملة أو العنوان", typed, { typed = it }, leading = Icons.Outlined.Search)
                Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
                    val tabs = if (ui.me.district) listOf("" to "الكل") + ui.store.constants!!.sub_statuses.map { it.key to it.label }
                    else listOf("" to "الكل", "sent,arrived" to "جديدة", "under_review" to "قيد المراجعة", "returned" to "معادة", "approved" to "معتمدة", "rejected" to "مرفوضة")
                    tabs.forEach { (k, label) ->
                        val n = if (k.isEmpty()) pager.counts.values.sum() else k.split(",").sumOf { pager.counts[it] ?: 0 }
                        FilterChip(status == k, { status = k }, { Text(if (n > 0) "$label ($n)" else label) })
                    }
                }
            }
            PagedList(pager, "لا توجد معاملات", { it.id }) { t ->
                Panel(onClick = { ui.nav.go(Screen.Submission(t.id)) }) {
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { Text(ltr(t.number), color = Muted, style = MaterialTheme.typography.labelMedium); Status(t.status, t.status_label) }
                    Text(t.title, fontWeight = FontWeight.Bold)
                    Text(listOfNotNull(if (ui.me.district) null else t.district.name, t.doc_type_label, ltr(t.ref_number)).joinToString("  •  "), color = Muted, style = MaterialTheme.typography.bodySmall)
                    Text("${t.created_by}  •  ${time(t.sent_at ?: t.created_at)}" + (if (t.revision > 1) "  •  تحديث رقم ${t.revision}" else "") + if (t.via_package) "  •  عبر حزمة" else "", color = Muted, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

private val EVENTS = mapOf("created" to "إنشاء المعاملة", "sent" to "إرسال إلى القسم", "arrived" to "وصول إلى القسم", "start" to "بدء المراجعة", "return" to "إعادة للاستكمال", "approve" to "اعتماد", "reject" to "رفض", "comment" to "رسالة")

@Composable
fun SubmissionScreen(id: String) {
    val ui = LocalUi.current
    val loader = rememberLoad("sub") { ui.api.get<Sub>("submissions/$id") }
    var ask by remember { mutableStateOf<Ask?>(null) }
    AskDialog(ask) { ask = null }
    fun act(action: String, done: String, unit: () -> String? = { null }): (String) -> Unit = { note ->
        ui.run(success = done, onError = { if (it.status == 409) loader.reload(); false }) { loader.value = ui.api.post<Sub>("submissions/$id/$action", "note" to note, "unit" to unit()) }
    }
    Page("معاملة تبادل") {
        Loaded(loader) { t ->
            Content {
                Panel {
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { Text(ltr(t.number), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = Navy); Status(t.status, t.status_label) }
                    if (t.decision_note.isNotEmpty()) Banner(t.decision_note, statusColor(t.status))
                    Field2("الناحية", t.district.name)
                    Field2("المرسل", t.created_by)
                    Field2("تاريخ الإرسال", t.sent_at?.let(::time))
                    Field2("المراجع", t.reviewer)
                    Field2("رقم القيد بالقسم", t.section_ref)
                    Field2("رسالة مرافقة", t.cover_note)
                    if (t.revision > 1) Field2("نوع الإرسال", "تحديث رقم ${t.revision}")
                    if (ui.me.district && ui.me.site_mode == "DISTRICT" && t.status == "sent") Banner(if (t.exported_at == null) "بانتظار تصديرها ضمن حزمة مشفرة" else "صُدّرت بتاريخ ${time(t.exported_at)} وبانتظار رد القسم")
                }
                t.previous_ref?.let { Banner("سبق اعتماد نسخة أقدم من هذه الوثيقة: $it. اعتماد هذه المعاملة يضيف إصداراً جديداً إليها، والإصدار السابق يبقى محفوظاً", Teal) }
                SubActions(t, { ask = it }, ::act)
                Panel("بيانات الوثيقة المرسلة", Icons.Outlined.Description) { DataFields(t.data.copy(doc_type_label = t.doc_type_label)) }
                Panel("الملفات (${t.files.size})", Icons.Outlined.AttachFile) {
                    if (t.files.isEmpty()) Text("لا توجد ملفات", color = Muted)
                    t.files.forEach { f -> FileRow(f, { ui.nav.go(Screen.Preview("submission-files/${f.id}", f.name, null, "submission-files/${f.id}/download".takeIf { ui.me.has("download") })) }) }
                }
                (t.source_document_id ?: t.section_document_id)?.let { d -> Outline(if (ui.me.district) "فتح الوثيقة الأصلية" else "فتح الوثيقة المقيدة في القسم", Icons.Outlined.OpenInNew, Modifier.fillMaxWidth()) { ui.nav.go(Screen.Document(d)) } }
                Panel("مسار المعاملة", Icons.Outlined.Timeline) {
                    t.events.forEach { e ->
                        Row(Modifier.padding(vertical = 5.dp), Arrangement.spacedBy(12.dp)) {
                            Icon(if (e.action == "comment") Icons.Outlined.ChatBubbleOutline else Icons.Outlined.RadioButtonChecked, null, Modifier.size(20.dp), tint = if (e.side == "section") Teal else Gold)
                            Column {
                                Text(EVENTS[e.action] ?: e.action, fontWeight = FontWeight.Bold)
                                if (e.note.isNotEmpty()) Text(e.note)
                                Text("${e.user} (${if (e.side == "section") "القسم" else "الناحية"})  •  ${time(e.at)}", color = Muted, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                    if ("comment" in t.actions) Outline("إضافة رسالة", Icons.Outlined.ChatBubbleOutline) { ask = Ask("رسالة على المعاملة", "تظهر للطرفين ضمن مسار المعاملة", "إرسال", "نص الرسالة", 1, action = act("comment", "أُرسلت الرسالة")) }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SubActions(t: Sub, ask: (Ask) -> Unit, act: (String, String, () -> String?) -> (String) -> Unit) {
    val none = { null }
    if (t.actions.none { it != "comment" }) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if ("send" in t.actions) Big("إرسال إلى القسم", Icons.Outlined.Send, color = Teal) { act("send", "أُرسلت المعاملة", none)("") }
        if ("start" in t.actions) Big("بدء المراجعة", Icons.Outlined.PlayArrow) { act("start", "المعاملة الآن قيد مراجعتك", none)("") }
        if ("approve" in t.actions) Big("قبول واعتماد", Icons.Outlined.Verified, color = Good) {
            var unit by mutableStateOf(t.target_units.firstOrNull()?.id)
            val pick: (@Composable () -> Unit)? = if (t.previous_ref != null) null else ({ Select("السجل الذي تُقيد فيه", t.target_units.map { Choice(it.id, it.name) }, unit, { unit = it }) })
            ask(Ask("اعتماد المعاملة", if (t.previous_ref != null) "سيُضاف إصدار جديد إلى الوثيقة المقيدة سابقاً." else "سيُنشأ قيد مستقل في سجلات القسم، ولا يتأثر بأي تعديل لاحق لدى الناحية.", "اعتماد", "ملاحظة (اختياري)", extra = pick, action = act("approve", "اعتُمدت المعاملة وقُيدت الوثيقة") { unit }))
        }
        if ("return" in t.actions) Outline("إعادة للاستكمال", Icons.Outlined.Replay, color = Warn) { ask(Ask("إعادة للاستكمال", confirm = "إعادة", note = "المطلوب استكماله", required = 3, action = act("return", "أُعيدت المعاملة إلى الناحية", none))) }
        if ("reject" in t.actions) Outline("رفض", Icons.Outlined.Cancel, color = Bad) { ask(Ask("رفض المعاملة", confirm = "رفض", note = "سبب الرفض", required = 3, danger = true, action = act("reject", "رُفضت المعاملة", none))) }
    }
}

/** تبادل الوثائق على قرص أو ذاكرة خارجية عند غياب الاتصال. */
@Composable
fun ExchangeScreen() {
    val ui = LocalUi.current
    val context = LocalContext.current
    val downloads = rememberDownloads()
    val loader = rememberLoad("ex") { ui.api.get<ExchangeInfo>("exchange") }
    var ask by remember { mutableStateOf<Ask?>(null) }
    var result by remember { mutableStateOf<ImportResult?>(null) }
    AskDialog(ask) { ask = null }
    result?.let { r -> AlertDialog({ result = null }, { TextButton({ result = null }) { Text("حسناً") } }, title = { Text("تم استيراد الحزمة") }, text = { Text("المصدر: ${r.sender}\nمعاملات جديدة: ${r.fresh}\nمعاملات محدثة: ${r.updated}\nمستوردة سابقاً: ${r.skipped}") }) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) ui.run("جارٍ فك التشفير والتحقق…") { result = ui.api.upload<ImportResult>("exchange/import", readable(context, uri)); loader.reload() }
    }
    fun export(name: String, vararg data: Pair<String, Any?>) = downloads.fetch(name) { ui.api.raw("POST", "exchange/export", body = ui.api.jsonBody(*data)).bytes.also { loader.reload() } }
    Page("تبادل الحزم المشفرة") {
        Loaded(loader) { x ->
            Content {
                val central = x.site_mode == "CENTRAL"
                Banner(if (central) "تُستخدم الحزم مع النواحي التي لا يصلها الاتصال ولديها خادم مستقل" else "صدّر المعاملات إلى ملف مشفر وانقله إلى القسم، ثم استورد ملف الرد", Teal)
                if (x.can_exchange) {
                    if (!central) Panel("إرسال المعاملات إلى القسم", Icons.Outlined.Upload) {
                        Big("تصدير المعاملات الجديدة", Icons.Outlined.FileDownload, Modifier.fillMaxWidth()) { export("معاملات-إلى-القسم.rmpkg") }
                        Outline("إعادة تصدير السابقة أيضاً (عند ضياع الملف)", null, Modifier.fillMaxWidth()) { export("معاملات-إلى-القسم.rmpkg", "include_previous" to true) }
                    }
                    Panel(if (central) "استيراد معاملات ناحية" else "استيراد ردود القسم", Icons.Outlined.Download) { Big("اختيار ملف الحزمة", Icons.Outlined.FolderOpen, Modifier.fillMaxWidth()) { pick.launch(arrayOf("*/*")) } }
                    if (central) Panel("تصدير الردود", Icons.Outlined.Upload) {
                        x.peers.filter { it.registered }.ifEmpty { Text("لم يُسجل مفتاح أي ناحية بعد", color = Muted); emptyList() }.forEach { p -> Outline(p.name, Icons.Outlined.FileDownload, Modifier.fillMaxWidth()) { export("رد-القسم-${p.name}.rmpkg", "district" to p.id) } }
                    }
                    Panel("آخر العمليات", Icons.Outlined.History) {
                        if (x.log.isEmpty()) Text("لا توجد عمليات", color = Muted)
                        x.log.forEach { l -> Text("${if (l.direction == "export") "تصدير" else "استيراد"} – ${l.peer} – ${l.items} معاملة"); Text("${l.user}  •  ${time(l.at)}", color = Muted, style = MaterialTheme.typography.bodySmall) }
                    }
                }
                if (x.can_manage_keys) {
                    Panel("مفتاح هذا الخادم", Icons.Outlined.Key) {
                        Text("انسخ المفتاح وسجّله على خادم الطرف الآخر، ثم تأكدا من تطابق البصمة هاتفياً أو وجهاً لوجه", color = Muted)
                        Field2("البصمة", ltr(x.fingerprint), true)
                        Outline("نسخ المفتاح", Icons.Outlined.ContentCopy) { (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("key", x.public_key)); ui.message("نُسخ المفتاح") }
                        Outline("حفظ المفتاح في ملف", Icons.Outlined.Save) { downloads.fetch("مفتاح-الخادم.txt") { x.public_key.toByteArray() } }
                    }
                    Panel("مفاتيح الأطراف الأخرى", Icons.Outlined.VpnKey) {
                        x.peers.forEach { p -> Field2(p.name, if (p.registered) "مسجل\n${ltr(p.fingerprint!!)}" else "غير مسجل") }
                        Outline("تسجيل مفتاح", Icons.Outlined.Add) {
                            ask = Ask("تسجيل مفتاح طرف آخر", "ألصق المفتاح كما استلمته. تسجيل مفتاح جديد للجهة نفسها يستبدل السابق.", "تسجيل", "المفتاح", 20) { k -> ui.run(success = "سُجل المفتاح. قارن البصمة مع الطرف الآخر") { ui.api.raw("POST", "exchange/key", body = ui.api.jsonBody("key" to k)); loader.reload() } }
                        }
                    }
                }
            }
        }
    }
}
