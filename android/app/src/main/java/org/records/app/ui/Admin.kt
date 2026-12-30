package org.records.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import org.records.app.*
import java.time.LocalDate

@Composable
fun StatisticsScreen() {
    val ui = LocalUi.current
    val c = ui.store.constants!!
    val downloads = rememberDownloads()
    var period by rememberSaveable { mutableStateOf("monthly") }
    var anchor by rememberSaveable { mutableStateOf(LocalDate.now().toString()) }
    var from by rememberSaveable { mutableStateOf(LocalDate.now().minusDays(29).toString()) }
    var to by rememberSaveable { mutableStateOf(LocalDate.now().toString()) }
    var unit by rememberSaveable { mutableStateOf<String?>(null) }
    var district by rememberSaveable { mutableStateOf<String?>(null) }
    var type by rememberSaveable { mutableStateOf<String?>(null) }
    var basis by rememberSaveable { mutableStateOf("entry") }
    var compare by rememberSaveable { mutableStateOf(false) }
    var filters by rememberSaveable { mutableStateOf(false) }
    val districts = if (ui.me.district) null else rememberLoad("units") { ui.api.get<Items<UnitRef>>("units") }
    val query = mapOf("period" to period, "anchor" to anchor, "from" to from, "to" to to, "unit" to unit, "district" to district, "doc_type" to type, "basis" to basis, "compare" to if (compare) "1" else "0")
    val loader = rememberLoad("stats:$query") { ui.api.get<Stats>("statistics", query) }
    Page("الإحصائيات والتقارير") {
        Content(1000.dp) {
            Panel("الفترة والنطاق", Icons.Outlined.DateRange) {
                val periods = listOf(Choice("daily", "يومية"), Choice("weekly", "أسبوعية"), Choice("monthly", "شهرية"), Choice("yearly", "سنوية"), Choice("custom", "فترة محددة"))
                Select("نوع الإحصائية", periods, period, { period = it!! })
                if (period == "custom") Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { DateInput("من", from, { from = it }, Modifier.weight(1f)); DateInput("إلى", to, { to = it }, Modifier.weight(1f)) }
                else DateInput(mapOf("daily" to "اليوم", "weekly" to "أي يوم من الأسبوع", "monthly" to "أي يوم من الشهر", "yearly" to "أي يوم من السنة")[period]!!, anchor, { anchor = it })
                TextButton({ filters = !filters }) { Icon(Icons.Outlined.FilterList, null); Spacer(Modifier.width(6.dp)); Text(if (filters) "إخفاء التصفية" else "تصفية حسب المكتب أو الناحية أو النوع") }
                if (filters) {
                    if (ui.me.units.size > 1) Select("المكتب", ui.me.units.map { Choice(it.id, it.name) }, unit, { unit = it }, none = "كل المكاتب")
                    val ds = districts?.value?.items?.filter { it.kind == "district" }.orEmpty()
                    if (ds.isNotEmpty()) Select("الناحية", ds.map { Choice(it.id, it.name) }, district, { district = it }, none = "الكل")
                    Select("نوع الوثيقة", c.doc_types, type, { type = it }, none = "كل الأنواع")
                    Select("أساس الاحتساب", listOf(Choice("entry", "تاريخ الإدخال في النظام"), Choice("doc", "تاريخ الوثيقة")), basis, { basis = it!! })
                }
                Row(Modifier.fillMaxWidth().clickable { compare = !compare }, verticalAlignment = Alignment.CenterVertically) { Switch(compare, { compare = it }); Spacer(Modifier.width(10.dp)); Text("مقارنة بالفترة السابقة") }
            }
            if (ui.me.has("export")) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("pdf" to "PDF", "xlsx" to "Excel", "docx" to "Word").forEach { (f, label) -> Outline(label, Icons.Outlined.FileDownload, Modifier.weight(1f)) { downloads.fetch("تقرير-إحصائي.$f") { ui.api.raw("GET", "statistics/export", query + ("format_type" to f)).bytes } } }
            }
            val s = loader.value
            if (s == null) { loader.error?.let { Banner(it.message!!, Bad) { loader.reload() } } ?: LinearProgressIndicator(Modifier.fillMaxWidth()); return@Content }
            Panel {
                Text(s.entity, style = MaterialTheme.typography.titleMedium, color = Navy)
                Text("إحصائية ${s.period_label} من ${ltr(s.from)} إلى ${ltr(s.to)}  •  ${s.doc_type_label}", color = Muted)
                val t = s.totals
                Grid(listOf("الإجمالي" to t.total, "معتمدة" to t.approved, "قيد المراجعة" to t.under_review, "معادة" to t.returned, "مرفوضة" to t.rejected, "مؤرشفة" to t.archived), 95) { (l, v), m ->
                    Column(m, horizontalAlignment = Alignment.CenterHorizontally) { Text("$v", style = MaterialTheme.typography.headlineSmall, color = Navy); Text(l, color = Muted, style = MaterialTheme.typography.bodySmall) }
                }
            }
            Panel("حركة الوثائق", Icons.Outlined.BarChart) { BarChart(s.series) }
            val head = listOf("الإجمالي", "معتمدة", "مراجعة", "معادة", "مرفوضة", "مسودات", "مؤرشفة")
            fun rows(l: List<StatRow>) = l.map { r -> listOf(r.label) + listOf(r.total, r.approved, r.under_review, r.returned, r.rejected, r.draft, r.archived).map(Int::toString) }
            Panel("حسب النوع") { DataTable(listOf("نوع الوثيقة") + head, rows(s.by_type)) }
            Panel("حسب المكتب") { DataTable(listOf("المكتب") + head, rows(s.by_unit)) }
            if (s.by_origin.isNotEmpty()) Panel("الوثائق المعتمدة الواردة من النواحي") { DataTable(listOf("الناحية") + head, rows(s.by_origin)) }
            if (s.submissions.isNotEmpty()) Panel("معاملات النواحي") {
                DataTable(listOf("الناحية", "الإجمالي", "قيد الإجراء", "معتمدة", "معادة", "مرفوضة"), s.submissions.map { r -> listOf(r.label) + listOf(r.total, r.pending, r.approved, r.returned, r.rejected).map(Int::toString) })
            }
            s.comparison?.let { x -> Panel("مقارنة بالفترة ${ltr(x.from)} – ${ltr(x.to)}") { DataTable(listOf("البند", "الحالية", "السابقة", "الفرق", "التغير"), x.rows.map { listOf(it.label, "${it.current}", "${it.previous}", ltr("%+d".format(java.util.Locale.ENGLISH, it.change)), it.percent?.let { p -> ltr("$p%") } ?: "—") }) } }
        }
    }
}

@Composable
fun UsersScreen() {
    val ui = LocalUi.current
    var typed by rememberSaveable { mutableStateOf("") }
    var q by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(typed) { kotlinx.coroutines.delay(400); q = typed }
    val pager = rememberPager("users:$q") { ui.api.get<org.records.app.Page<UserRow>>("users", mapOf("q" to q, "page" to "$it")) }
    Page("المستخدمون والصلاحيات", fab = { ExtendedFloatingActionButton({ Text("مستخدم جديد") }, { Icon(Icons.Outlined.PersonAdd, "مستخدم جديد") }, { ui.nav.go(Screen.UserForm()) }, containerColor = Gold, contentColor = Color.White) }) {
        Column {
            Box(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp)) { Input("بحث بالاسم", typed, { typed = it }, leading = Icons.Outlined.Search) }
            PagedList(pager, "لا يوجد مستخدمون ضمن نطاقك", { it.id }) { u ->
                Panel(onClick = if (u.id == ui.me.id) null else ({ ui.nav.go(Screen.UserForm(u.id)) })) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(Icons.Outlined.Person, null, tint = if (u.is_active) Teal else Muted)
                        Column(Modifier.weight(1f)) {
                            Text(u.full_name, fontWeight = FontWeight.Bold)
                            Text("${ltr(u.username)}  •  ${u.role_label}  •  ${u.unit.name}", color = Muted, style = MaterialTheme.typography.bodySmall)
                        }
                        if (!u.is_active) Tag("موقوف", Bad) else if (u.must_change_password) Tag("كلمة مؤقتة", Warn)
                    }
                }
            }
        }
    }
}

@Composable
fun UserFormScreen(id: String?) {
    val ui = LocalUi.current
    val options = rememberLoad("opts") { ui.api.get<UserOptions>("users/options") }
    val user = if (id == null) null else rememberLoad("user") { ui.api.get<UserRow>("users/$id") }
    Page(if (id == null) "مستخدم جديد" else "بيانات المستخدم") {
        Loaded(options) { o -> if (user == null) UserEditor(o, null) {} else Loaded(user) { u -> key(u) { UserEditor(o, u) { user.value = it } } } }
    }
}

@Composable
private fun PermRow(label: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) =
    Row(Modifier.fillMaxWidth().clickable(enabled) { onChange(!checked) }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) { Checkbox(checked, onChange, enabled = enabled); Text(label, color = if (enabled) Ink else Muted) }

@Composable
private fun UserEditor(o: UserOptions, u: UserRow?, updated: (UserRow) -> Unit) {
    val ui = LocalUi.current
    val labels = ui.store.constants!!.perms
    var username by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf(u?.full_name ?: "") }
    var role by rememberSaveable { mutableStateOf(u?.role ?: o.roles.singleOrNull()?.key) }
    var unit by rememberSaveable { mutableStateOf(u?.unit?.id) }
    var perms by rememberSaveable { mutableStateOf(ArrayList(u?.perms ?: o.roles.find { it.key == role }?.perms ?: emptyList())) }
    var errors by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var password by rememberSaveable { mutableStateOf<String?>(null) }
    var ask by remember { mutableStateOf<Ask?>(null) }
    AskDialog(ask) { ask = null }
    password?.let { p ->
        AlertDialog({}, { TextButton({ password = null; if (u == null) ui.nav.back() }) { Text("سلّمتها للمستخدم") } }, title = { Text("كلمة المرور المؤقتة") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    androidx.compose.foundation.text.selection.SelectionContainer { Text(ltr(p), style = MaterialTheme.typography.headlineMedium, color = Navy) }
                    Text("لن تظهر مرة أخرى. سيُطلب من المستخدم تغييرها عند أول دخول")
                }
            })
    }
    val spec = o.roles.find { it.key == role }
    val units = o.units.filter { it.kind == spec?.unit_kind }
    LaunchedEffect(role) { if (units.none { it.id == unit }) unit = units.singleOrNull()?.id }
    Content {
        Panel("الحساب", Icons.Outlined.Person) {
            Input("الاسم الكامل", name, { name = it }, error = errors["full_name"])
            if (u == null) Input("اسم المستخدم", username, { username = it }, error = errors["username"], hint = "أحرف إنجليزية وأرقام دون مسافات", keyboard = KeyboardOptions(keyboardType = KeyboardType.Ascii)) else Field2("اسم المستخدم", ltr(u.username))
            Select("الدور", o.roles.map { Choice(it.key, it.label) }, role, { r -> role = r; perms = ArrayList(o.roles.first { it.key == r }.perms) }, error = errors["role"])
            if (units.size > 1) Select("الجهة", units.map { Choice(it.id, it.name) }, unit, { unit = it }, error = errors["unit"], enabled = u == null || spec?.unit_kind != "district") else units.firstOrNull()?.let { Field2("الجهة", it.name) }
        }
        if (spec != null) Panel("الصلاحيات", Icons.Outlined.VerifiedUser) {
            Text("الصلاحيات المعتادة للدور محددة مسبقاً، ويمكن تعديلها. الخادم يمنع منح صلاحية لا تملكها", color = Muted, style = MaterialTheme.typography.bodySmall)
            errors["perms"]?.let { Banner(it, Bad) }
            labels.filter { it.key in spec.allowed }.forEach { p ->
                PermRow(p.label, p.key in perms, p.key in perms || p.key in spec.perms || ui.me.has(p.key) || ui.me.role == "sysadmin") { on -> perms = ArrayList(if (on) perms + p.key else perms - p.key) }
            }
        }
        Big(if (u == null) "إنشاء الحساب" else "حفظ التعديلات", Icons.Outlined.Save, Modifier.fillMaxWidth()) {
            ui.run(success = if (u == null) null else "حُفظت التعديلات", onError = { errors = it.error.fields; false }) {
                if (u == null) password = ui.api.post<UserCreated>("users", "username" to username, "full_name" to name, "role" to role, "unit" to unit, "perms" to perms).temporary_password
                else updated(ui.api.send("PATCH", "users/${u.id}", "full_name" to name, "role" to role, "unit" to unit, "perms" to perms))
            }
        }
        if (u != null) {
            if (o.can_grant && u.unit.kind == "office") Grants(o, u, updated)
            Outline("كلمة مرور مؤقتة جديدة وفتح القفل", Icons.Outlined.LockReset, Modifier.fillMaxWidth()) {
                ask = Ask("إعادة تعيين كلمة المرور", "ستنتهي جلسات ${u.full_name} الحالية", "إعادة تعيين") { ui.run { password = ui.api.post<TempPassword>("users/${u.id}/password").temporary_password } }
            }
            Outline(if (u.is_active) "إيقاف الحساب" else "تفعيل الحساب", if (u.is_active) Icons.Outlined.Block else Icons.Outlined.Check, Modifier.fillMaxWidth(), color = if (u.is_active) Bad else Good) {
                ask = Ask(if (u.is_active) "إيقاف الحساب" else "تفعيل الحساب", if (u.is_active) "لن يستطيع ${u.full_name} الدخول، وتبقى سجلاته محفوظة باسمه" else "", "تأكيد", danger = u.is_active) { ui.run(success = "تم") { updated(ui.api.send("PATCH", "users/${u.id}", "is_active" to !u.is_active)) } }
            }
        }
    }
}

@Composable
private fun Grants(o: UserOptions, u: UserRow, updated: (UserRow) -> Unit) {
    val ui = LocalUi.current
    val labels = ui.store.constants!!.perms
    var add by remember { mutableStateOf<String?>(null) }
    fun save(list: List<Grant>) = ui.run(success = "حُفظت صلاحيات الوصول") { updated(ui.api.send("PATCH", "users/${u.id}", "grants" to list.map { mapOf("unit" to it.unit, "perms" to it.perms) })) }
    Panel("الوصول إلى مكاتب أخرى", Icons.Outlined.Apartment) {
        Text("الأصل أن الموظف لا يرى إلا مكتبه", color = Muted, style = MaterialTheme.typography.bodySmall)
        u.grants.forEach { g ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text(g.unit_name, fontWeight = FontWeight.Bold); Text(labels.filter { it.key in g.perms }.joinToString("، ") { it.label }, color = Muted, style = MaterialTheme.typography.bodySmall) }
                IconButton({ save(u.grants - g) }) { Icon(Icons.Outlined.Close, "إلغاء الوصول إلى ${g.unit_name}", tint = Bad) }
            }
        }
        val free = o.internal_units.filter { x -> x.id != u.unit.id && u.grants.none { it.unit == x.id } }
        Select("منح وصول إلى مكتب", free.map { Choice(it.id, it.name) }, add, { add = it })
        add?.let { target ->
            var perms by remember(target) { mutableStateOf(setOf("view")) }
            labels.filter { it.key in o.grantable }.forEach { p -> PermRow(p.label, p.key in perms, p.key != "view") { on -> perms = if (on) perms + p.key else perms - p.key } }
            Big("منح الوصول", Icons.Outlined.Check) { save(u.grants + Grant(target, perms = perms.toList())) }
        }
    }
}

@Composable
fun AuditScreen() {
    val ui = LocalUi.current
    var kind by rememberSaveable { mutableStateOf<String?>(null) }
    var from by rememberSaveable { mutableStateOf("") }
    var to by rememberSaveable { mutableStateOf("") }
    val pager = rememberPager("audit:$kind:$from:$to") { ui.api.get<org.records.app.Page<AuditRow>>("audit", mapOf("action" to kind, "date_from" to from, "date_to" to to, "page" to "$it")) }
    Page("سجل العمليات") {
        Column {
            Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp), Arrangement.spacedBy(4.dp)) {
                Select("نوع العملية", listOf(Choice("auth", "الدخول والجلسات"), Choice("user", "المستخدمون"), Choice("document", "الوثائق"), Choice("attachment", "المرفقات"), Choice("submission", "معاملات النواحي"), Choice("statistics", "الإحصائيات"), Choice("exchange", "تبادل الحزم"), Choice("backup", "النسخ الاحتياطي"), Choice("settings", "الإعدادات"), Choice("unit", "المكاتب")), kind, { kind = it }, none = "كل العمليات")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { DateInput("من", from, { from = it }, Modifier.weight(1f), optional = true); DateInput("إلى", to, { to = it }, Modifier.weight(1f), optional = true) }
            }
            PagedList(pager, "لا توجد عمليات مطابقة", { it.id }) { a ->
                Panel {
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { Text(a.action_label, fontWeight = FontWeight.Bold, color = if (a.action == "auth.failed" || a.action.endsWith("delete")) Bad else Navy); Text(time(a.at), color = Muted, style = MaterialTheme.typography.bodySmall) }
                    if (a.label.isNotEmpty()) Text(a.label)
                    if (a.note.isNotEmpty()) Text("السبب: ${a.note}", color = Muted)
                    Text(listOfNotNull(a.user, a.ip?.let(::ltr)).joinToString("  •  "), color = Muted, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
fun SystemScreen() {
    val ui = LocalUi.current
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val settings = rememberLoad("set") { ui.api.get<Items<SettingRow>>("settings") }
    val backups = rememberPager("bk") { ui.api.get<org.records.app.Page<BackupRow>>("backups", mapOf("page" to "$it")) }
    // متابعة النسخة الجارية حتى تكتمل
    LaunchedEffect(backups.items.toList()) { if (backups.items.any { it.status in listOf("requested", "running") }) { kotlinx.coroutines.delay(4000); backups.reload() } }
    Page("الإعدادات والنسخ الاحتياطي") {
        Column {
            PrimaryTabRow(tab, containerColor = Color.White) { listOf("النسخ الاحتياطية", "إعدادات النظام").forEachIndexed { i, t -> Tab(tab == i, { tab = i }, text = { Text(t) }) } }
            if (tab == 0) PagedList(backups, "لا توجد نسخ احتياطية بعد", { it.id }, header = {
                item {
                    Column(Modifier.widthIn(max = 900.dp), Arrangement.spacedBy(10.dp)) {
                        Banner("تُنشأ نسخة مشفرة كل يوم تلقائياً. انسخ مجلد النسخ من الخادم إلى قرص خارجي بانتظام، واحفظ مفتاح التشفير منفصلاً. الاستعادة تتم من جهاز الخادم وفق الدليل", Teal)
                        Big("إنشاء نسخة احتياطية الآن", Icons.Outlined.Backup, Modifier.fillMaxWidth()) { ui.run(success = "بدأ إنشاء النسخة، ستظهر نتيجتها هنا") { ui.api.raw("POST", "backups", body = ui.api.jsonBody()); backups.reload() } }
                    }
                }
            }) { b ->
                Panel {
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) { Text("نسخة ${b.kind}", fontWeight = FontWeight.Bold); Status(b.status, b.status_label) }
                    Text(time(b.created_at) + if (b.size > 0) "  •  ${size(b.size)}" else "", color = Muted, style = MaterialTheme.typography.bodySmall)
                    if (b.filename.isNotEmpty()) Text(ltr(b.filename), style = MaterialTheme.typography.bodySmall)
                    if (b.verified && b.status == "done") Tag("تم التحقق من سلامتها", Good, Icons.Outlined.Verified)
                    if (b.error.isNotEmpty()) Banner(b.error, Bad)
                }
            } else Loaded(settings) { s ->
                val values = remember(s) { mutableStateMapOf(*s.items.map { it.key to it.value }.toTypedArray()) }
                var errors by remember(s) { mutableStateOf<Map<String, String>>(emptyMap()) }
                Content {
                    s.items.forEach { x -> Input(x.label, values[x.key] ?: "", { values[x.key] = it }, error = errors[x.key], hint = if (x.numeric) "بين ${x.min} و${x.max}" else null, keyboard = if (x.numeric) KeyboardOptions(keyboardType = KeyboardType.Number) else KeyboardOptions.Default) }
                    Big("حفظ الإعدادات", Icons.Outlined.Save, Modifier.fillMaxWidth()) {
                        val changed = s.items.filter { values[it.key] != it.value }.map { it.key to values[it.key] }
                        if (changed.isEmpty()) ui.message("لا توجد تغييرات") else ui.run(success = "حُفظت الإعدادات", onError = { errors = it.error.fields; false }) { settings.value = ui.api.send<Items<SettingRow>>("PATCH", "settings", *changed.toTypedArray()); ui.store.saveInfo(ui.api.get("info")) }
                    }
                }
            }
        }
    }
}

@Composable
fun AccountScreen() {
    val ui = LocalUi.current
    val sessions = rememberLoad("ses") { ui.api.get<Items<SessionRow>>("auth/sessions") }
    Page("حسابي") {
        Loaded(sessions) { s ->
            Content {
                val me = ui.me
                Panel(me.full_name, Icons.Outlined.AccountCircle) {
                    Field2("اسم المستخدم", ltr(me.username)); Field2("الدور", me.role_label); Field2("الجهة", me.unit.name)
                    Field2("الصلاحيات", ui.store.constants!!.perms.filter { me.has(it.key) }.joinToString("، ") { it.label })
                    Field2("إصدار التطبيق", ltr(BuildConfig.VERSION_NAME)); Field2("الخادم", ltr(ui.store.server.toString()))
                }
                Panel("الأجهزة المسجلة الدخول", Icons.Outlined.Devices) {
                    s.items.forEach { x ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) { Text(x.device + if (x.current) " (هذا الجهاز)" else ""); Text("آخر نشاط ${time(x.last_used_at)}", color = Muted, style = MaterialTheme.typography.bodySmall) }
                            if (!x.current) TextButton({ ui.run(success = "أُنهيت الجلسة") { ui.api.raw("DELETE", "auth/sessions/${x.id}"); sessions.reload() } }) { Text("إنهاء", color = Bad) }
                        }
                    }
                }
                Panel("تغيير كلمة المرور", Icons.Outlined.Lock) { PasswordForm(ui.store) { ui.message("تم تغيير كلمة المرور وإنهاء الجلسات الأخرى"); sessions.reload() } }
            }
        }
    }
}
