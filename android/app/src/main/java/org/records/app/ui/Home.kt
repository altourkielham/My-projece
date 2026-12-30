package org.records.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.records.app.*

fun typeIcon(key: String): ImageVector = when (key) {
    "report" -> Icons.Outlined.Description
    "study" -> Icons.Outlined.School
    "briefing" -> Icons.Outlined.Campaign
    "incoming" -> Icons.Outlined.MarkEmailRead
    "outgoing" -> Icons.Outlined.Send
    "statistic" -> Icons.Outlined.BarChart
    "periodic" -> Icons.Outlined.EventRepeat
    "correspondence" -> Icons.Outlined.Forum
    "archive" -> Icons.Outlined.Inventory2
    else -> Icons.Outlined.RateReview
}

@Composable
fun StatCard(label: String, value: Int?, icon: ImageVector, modifier: Modifier = Modifier, onClick: () -> Unit) =
    Card(onClick, modifier.heightIn(min = 112.dp), colors = CardDefaults.cardColors(containerColor = Color.White), border = BorderStroke(1.dp, Line)) {
        Column(Modifier.padding(14.dp)) {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                if (value != null) Text(value.toString(), style = MaterialTheme.typography.headlineMedium, color = Navy)
                Icon(icon, null, tint = Teal, modifier = Modifier.size(26.dp))
            }
            Text(label, style = MaterialTheme.typography.bodyMedium, color = Muted, maxLines = 2)
        }
    }

/** شبكة متجاوبة: عمودان على الهاتف وأكثر على الأجهزة اللوحية. */
@Composable
fun <T> Grid(items: List<T>, min: Int = 160, cell: @Composable (T, Modifier) -> Unit) = BoxWithConstraints {
    val n = (maxWidth.value / min).toInt().coerceIn(1, 5)
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        items.chunked(n).forEach { row ->
            Row(Modifier.height(IntrinsicSize.Max), Arrangement.spacedBy(10.dp)) {
                row.forEach { cell(it, Modifier.weight(1f).fillMaxHeight()) }
                repeat(n - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

private class CardInfo(val label: String, val value: Int, val icon: ImageVector, val screen: Screen)

@Composable
fun HomeScreen() {
    val ui = LocalUi.current
    val me = ui.me
    if (me.units.isEmpty()) return AdminHome()
    val loader = rememberLoad("dash") { ui.api.get<Dashboard>("dashboard") }
    val addable = me.unitsWith("add")
    Page("لوحة التحكم", {
        IconButton({ ui.nav.go(Screen.Search) }) { Icon(Icons.Outlined.Search, "بحث") }
        IconButton({ ui.nav.go(Screen.Notes) }) { BadgedBox({ if (ui.unread > 0) Badge { Text("${ui.unread}") } }) { Icon(Icons.Outlined.Notifications, "التنبيهات") } }
    }, fab = {
        if (addable.isNotEmpty()) ExtendedFloatingActionButton({ Text("وثيقة جديدة") }, { Icon(Icons.Outlined.Add, "وثيقة جديدة") }, { ui.nav.go(Screen.DocumentForm(unit = addable.singleOrNull()?.id)) }, containerColor = Gold, contentColor = Color.White)
    }) {
        Loaded(loader) { d ->
            Content(1100.dp) {
                Text("${me.unit.name} – ${me.role_label}", style = MaterialTheme.typography.titleMedium, color = Navy)
                val s = d.submissions
                fun docs(title: String, vararg f: Pair<String, String>) = Screen.Documents(title, mapOf(*f))
                fun type(k: String) = d.types.first { it.key == k }.value
                val cards = buildList {
                    add(CardInfo("إجمالي الوثائق", d.totals.total, Icons.Outlined.Folder, docs("جميع الوثائق")))
                    if (s.enabled && !me.district) add(CardInfo("معاملات النواحي الجديدة", s.fresh, Icons.Outlined.MoveToInbox, Screen.Submissions("sent,arrived")))
                    if (s.enabled && me.district) add(CardInfo("معاملات أعادها القسم", s.returned, Icons.Outlined.Replay, Screen.Submissions("returned")))
                    add(CardInfo("التقارير", type("report"), typeIcon("report"), docs("سجل التقارير", "doc_type" to "report")))
                    add(CardInfo("الدراسات", type("study"), typeIcon("study"), docs("سجل الدراسات", "doc_type" to "study")))
                    add(CardInfo("الكتب الواردة", type("incoming"), typeIcon("incoming"), docs("سجل الكتب الواردة", "doc_type" to "incoming")))
                    add(CardInfo("الكتب الصادرة", type("outgoing"), typeIcon("outgoing"), docs("سجل الكتب الصادرة", "doc_type" to "outgoing")))
                    add(CardInfo("الإحاطات والأحداث الإدارية", type("briefing"), typeIcon("briefing"), docs("سجل الإحاطات والأحداث", "doc_type" to "briefing")))
                    add(CardInfo("الوثائق المؤرشفة", d.totals.archived, Icons.Outlined.Inventory2, Screen.Archive))
                    add(CardInfo("قيد المراجعة", d.totals.under_review, Icons.Outlined.RateReview, docs("الوثائق قيد المراجعة", "status" to "under_review")))
                    add(CardInfo("معادة للاستكمال", d.totals.returned, Icons.Outlined.Replay, docs("الوثائق المعادة للاستكمال", "status" to "returned")))
                }
                Grid(cards) { c, m -> StatCard(c.label, c.value, c.icon, m) { ui.nav.go(c.screen) } }
                var monthly by rememberSaveable { mutableStateOf(false) }
                Panel("حركة الوثائق المضافة", Icons.Outlined.BarChart) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(!monthly, { monthly = false }, { Text("آخر 30 يوماً") })
                        FilterChip(monthly, { monthly = true }, { Text("آخر 12 شهراً") })
                    }
                    BarChart(if (monthly) d.monthly else d.daily)
                }
                Panel("الوثائق حسب النوع", Icons.Outlined.Category) { HBars(d.types) { ui.nav.go(docs(it.label, "doc_type" to it.key)) } }
                Spacer(Modifier.height(70.dp))
            }
        }
    }
}

/** مدير النظام دور تقني: لا يرى محتوى الوثائق. */
@Composable
private fun AdminHome() {
    val ui = LocalUi.current
    Page("لوحة مدير النظام") {
        Content(900.dp) {
            Text("أهلاً، ${ui.me.full_name}", style = MaterialTheme.typography.titleLarge, color = Navy)
            Banner("هذا الحساب مخصص للإدارة التقنية، ولا يطلع على محتوى الوثائق", Teal)
            val items = buildList {
                if (ui.me.has("manage_users")) add(Triple("المستخدمون والصلاحيات", Icons.Outlined.ManageAccounts, Screen.Users as Screen))
                if (ui.me.has("manage_units")) add(Triple("أسماء المكاتب", Icons.Outlined.Apartment, Screen.Units as Screen))
                if (ui.me.has("manage_system")) add(Triple("الإعدادات والنسخ الاحتياطي", Icons.Outlined.Settings, Screen.System as Screen))
                if (ui.me.has("manage_system")) add(Triple("مفاتيح تبادل الحزم", Icons.Outlined.EnhancedEncryption, Screen.Exchange as Screen))
                if (ui.me.has("view_audit")) add(Triple("سجل العمليات", Icons.Outlined.History, Screen.Audit as Screen))
            }
            Grid(items) { (label, icon, screen), m -> StatCard(label, null, icon, m) { ui.nav.root(screen) } }
        }
    }
}

@Composable
fun UnitsScreen() {
    val ui = LocalUi.current
    val loader = rememberLoad("units") { ui.api.get<Items<UnitRef>>("units") }
    var rename by remember { mutableStateOf<UnitRef?>(null) }
    rename?.let { u ->
        var name by remember(u) { mutableStateOf(u.name) }
        AskDialog(Ask("تغيير اسم المكتب", "تبقى سجلات المكتب وأرشيفه وإحصائياته وصلاحياته كما هي", "حفظ الاسم", extra = { Input("الاسم الجديد", name, { name = it }) }) {
            ui.run(success = "تم تغيير الاسم") { ui.api.send<UnitRef>("PATCH", "units/${u.id}", "name" to name); loader.reload(); ui.store.me = ui.api.get("auth/me") }
        }) { rename = null }
    }
    Page("المكاتب") {
        Loaded(loader) { list ->
            Content(900.dp) {
                listOf("section" to "القسم الداخلي", "office" to "المكاتب الإدارية", "district" to "مكاتب النواحي").forEach { (kind, title) ->
                    val units = list.items.filter { it.kind == kind }
                    if (units.isNotEmpty()) {
                        Text(title, style = MaterialTheme.typography.titleMedium, color = Navy)
                        if (kind == "district" && !ui.me.has("manage_system")) Text("سجلات النواحي مستقلة؛ يصل منها ما ترسله الناحية فقط", color = Muted, style = MaterialTheme.typography.bodySmall)
                    }
                    units.forEach { u ->
                        Panel(onClick = if (u.viewable) ({ ui.nav.go(Screen.Registers(u.id, u.name)) }) else if (kind == "district" && ui.me.has("review")) ({ ui.nav.go(Screen.Submissions()) }) else null) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Icon(if (kind == "district") Icons.Outlined.LocationCity else Icons.Outlined.Apartment, null, tint = Teal)
                                Column(Modifier.weight(1f)) {
                                    Text(u.name, fontWeight = FontWeight.Bold)
                                    Text(listOfNotNull(ltr(u.code), u.count?.let { "$it وثيقة" }).joinToString("  •  "), color = Muted, style = MaterialTheme.typography.bodySmall)
                                }
                                if (u.renamable) IconButton({ rename = u }) { Icon(Icons.Outlined.Edit, "تغيير اسم ${u.name}", tint = Navy) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun RegistersScreen(s: Screen.Registers) {
    val ui = LocalUi.current
    val loader = rememberLoad("reg") { ui.api.get<Items<RegisterRow>>("registers", mapOf("unit" to s.unit)) }
    val add = ui.me.unitsWith("add").filter { s.unit == null || it.id == s.unit }
    Page(s.name ?: if (s.unit != null) ui.me.unit.name else "السجلات", fab = {
        if (add.isNotEmpty()) ExtendedFloatingActionButton({ Text("وثيقة جديدة") }, { Icon(Icons.Outlined.Add, "وثيقة جديدة") }, { ui.nav.go(Screen.DocumentForm(unit = add.singleOrNull()?.id)) }, containerColor = Gold, contentColor = Color.White)
    }) {
        Loaded(loader) { list ->
            Content(1000.dp) {
                Grid(list.items) { r, m ->
                    StatCard(r.label, r.count, typeIcon(r.key), m) {
                        val f = when (r.key) { "archive" -> mapOf("archived" to "1"); "review" -> mapOf("status" to "under_review"); else -> mapOf("doc_type" to r.key) }
                        ui.nav.go(Screen.Documents(r.label, f + listOfNotNull(s.unit?.let { "unit" to it }), r.key.takeIf { it != "archive" && it != "review" }))
                    }
                }
                Spacer(Modifier.height(70.dp))
            }
        }
    }
}

@Composable
fun NotesScreen() {
    val ui = LocalUi.current
    val pager = rememberPager("notes") { ui.api.get<org.records.app.Page<Note>>("notifications", mapOf("page" to "$it")) }
    LaunchedEffect(pager.items.size) { pager.items.maxOfOrNull { it.created_at }?.let { if (it > ui.store.lastSeen) ui.store.lastSeen = it } }
    Page("التنبيهات", {
        TextButton({ ui.run { ui.unread = ui.api.post<Unread>("notifications").unread; pager.reload() } }) { Text("قراءة الكل", color = Color.White) }
    }) {
        PagedList(pager, "لا توجد تنبيهات", { it.id }) { n ->
            Panel(onClick = {
                ui.run { if (!n.read) ui.unread = ui.api.post<Unread>("notifications", "id" to n.id).unread }
                n.link_id?.let { ui.nav.go(if (n.link_type == "submission") Screen.Submission(it) else Screen.Document(it)) }
            }) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Icon(if (n.read) Icons.Outlined.Notifications else Icons.Outlined.NotificationsActive, null, tint = if (n.read) Muted else Gold)
                    Column {
                        Text(n.title, fontWeight = if (n.read) FontWeight.Normal else FontWeight.Bold)
                        if (n.body.isNotEmpty()) Text(n.body, style = MaterialTheme.typography.bodyMedium, color = Muted)
                        Text(time(n.created_at), style = MaterialTheme.typography.bodySmall, color = Muted)
                    }
                }
            }
        }
    }
}
