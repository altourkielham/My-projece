package org.records.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.records.app.ApiException
import org.records.app.Choice
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** يعزل اتجاه الأرقام المرجعية والتواريخ كي لا ينقلب ترتيبها داخل النص العربي. */
fun ltr(s: String) = "\u2066$s\u2069"
fun time(iso: String?): String = iso?.let {
    runCatching { ltr(OffsetDateTime.parse(it).atZoneSameInstant(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("yyyy-MM-dd\u00A0HH:mm", java.util.Locale.ENGLISH))) }.getOrDefault(it)
} ?: "—"
fun size(b: Long) = when {
    b >= 1 shl 20 -> "%.1f م.ب".format(java.util.Locale.ENGLISH, b / 1048576.0)
    else -> "${maxOf(b / 1024, 1)} ك.ب"
}

@Composable
fun Page(title: String, actions: @Composable RowScope.() -> Unit = {}, fab: @Composable () -> Unit = {}, bottom: @Composable () -> Unit = {}, body: @Composable () -> Unit) {
    val nav = LocalUi.current.nav
    val menu = LocalMenu.current
    Scaffold(
        contentWindowInsets = WindowInsets.safeDrawing,
        topBar = {
            @OptIn(ExperimentalMaterial3Api::class)
            TopAppBar(
                title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleLarge) },
                navigationIcon = {
                    if (nav.stack.size > 2 || (nav.stack.size == 2 && (menu == null || !nav.fromMenu))) IconButton({ nav.back() }) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "رجوع") }
                    else if (menu != null) IconButton(menu) { Icon(Icons.Outlined.Menu, "القائمة") }
                },
                actions = actions,
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Navy, titleContentColor = Color.White, navigationIconContentColor = Color.White, actionIconContentColor = Color.White),
            )
        },
        floatingActionButton = fab, bottomBar = bottom,
    ) { Box(Modifier.padding(it).consumeWindowInsets(it).fillMaxSize()) { body() } }
}

val LocalMenu = staticCompositionLocalOf<(() -> Unit)?> { null }

/** عمود قابل للتمرير بعرض مريح للقراءة على الأجهزة اللوحية. */
@Composable
fun Content(maxWidth: Dp = 820.dp, content: @Composable ColumnScope.() -> Unit) =
    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = maxWidth).fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp), content = content)
    }

@Composable
fun Panel(title: String? = null, icon: ImageVector? = null, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val body: @Composable ColumnScope.() -> Unit = {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (title != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (icon != null) Icon(icon, null, tint = Teal, modifier = Modifier.size(22.dp))
                Text(title, style = MaterialTheme.typography.titleMedium, color = Navy)
            }
            content()
        }
    }
    val colors = CardDefaults.cardColors(containerColor = Color.White)
    val border = BorderStroke(1.dp, Line)
    if (onClick != null) Card(onClick, Modifier.fillMaxWidth(), colors = colors, border = border, content = body)
    else Card(Modifier.fillMaxWidth(), colors = colors, border = border, content = body)
}

@Composable
fun <T : Any> Loaded(loader: Loader<T>, content: @Composable (T) -> Unit) {
    val v = loader.value
    when {
        v != null -> @OptIn(ExperimentalMaterial3Api::class) PullToRefreshBox(loader.loading, { loader.reload() }, Modifier.fillMaxSize()) {
            Column {
                loader.error?.let { Banner("تعذر التحديث، البيانات المعروضة قد تكون قديمة. ${it.message}", Bad) }
                content(v)
            }
        }
        loader.error != null -> ErrorBox(loader.error!!) { loader.reload() }
        else -> Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
    }
}

@Composable
fun ErrorBox(e: ApiException, retry: () -> Unit) = Column(
    Modifier.fillMaxSize().padding(32.dp), Arrangement.spacedBy(12.dp, Alignment.CenterVertically), Alignment.CenterHorizontally,
) {
    Icon(if (e.offline) Icons.Outlined.WifiOff else Icons.Outlined.ErrorOutline, null, Modifier.size(52.dp), tint = Bad)
    Text(e.message!!, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyLarge)
    Button(retry) { Text("إعادة المحاولة") }
}

@Composable
fun Banner(text: String, color: Color = Warn, onClick: (() -> Unit)? = null) = Row(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(color.copy(alpha = .1f)).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(12.dp),
    Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
) {
    Icon(Icons.Outlined.Info, null, tint = color)
    Text(text, style = MaterialTheme.typography.bodyMedium)
}

@Composable
fun Empty(text: String) = Column(Modifier.fillMaxWidth().padding(40.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) {
    Icon(Icons.Outlined.Inbox, null, Modifier.size(48.dp), tint = Color(0xFFA9B7C1))
    Text(text, color = Muted, textAlign = TextAlign.Center)
}

@Composable
fun <T : Any> PagedList(pager: Pager<T>, empty: String, key: (T) -> Any, header: LazyListScope.() -> Unit = {}, row: @Composable LazyItemScope.(T) -> Unit) {
    if (pager.total < 0) {
        pager.error?.let { ErrorBox(it) { pager.reload() } } ?: Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
        return
    }
    val state = rememberLazyListState()
    val nearEnd by remember(pager) { derivedStateOf { (state.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= state.layoutInfo.totalItemsCount - 5 } }
    LaunchedEffect(nearEnd, pager.items.size) { if (nearEnd) pager.more() }
    @OptIn(ExperimentalMaterial3Api::class)
    PullToRefreshBox(pager.loading && pager.items.isEmpty(), { pager.reload() }, Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), state, PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            header()
            pager.error?.let { item { Banner(it.message!!, Bad) { pager.reload() } } }
            if (pager.items.isEmpty() && pager.error == null) item { Empty(empty) }
            items(pager.items, key) { Box(Modifier.widthIn(max = 900.dp).fillMaxWidth()) { row(it) } }
            if (pager.page < pager.pages || pager.loading) item { CircularProgressIndicator(Modifier.padding(12.dp).size(28.dp)) }
        }
    }
}

fun statusColor(s: String) = when (s) {
    "approved", "done" -> Good
    "rejected", "failed" -> Bad
    "returned" -> Warn
    "draft", "expired" -> Muted
    else -> Teal
}
private fun statusIcon(s: String) = when (s) {
    "approved", "done" -> Icons.Outlined.CheckCircle
    "rejected", "failed" -> Icons.Outlined.Cancel
    "returned" -> Icons.Outlined.Replay
    "draft" -> Icons.Outlined.EditNote
    "sent" -> Icons.Outlined.Send
    "arrived" -> Icons.Outlined.MoveToInbox
    else -> Icons.Outlined.HourglassTop
}

@Composable
fun Status(key: String, label: String) = Tag(label, statusColor(key), statusIcon(key))

@Composable
fun Tag(label: String, color: Color = Muted, icon: ImageVector? = null) = Row(
    Modifier.clip(RoundedCornerShape(20.dp)).background(color.copy(alpha = .11f)).padding(horizontal = 9.dp, vertical = 2.dp),
    Arrangement.spacedBy(4.dp), Alignment.CenterVertically,
) {
    if (icon != null) Icon(icon, null, Modifier.size(15.dp), tint = color)
    Text(label, color = color, style = MaterialTheme.typography.labelMedium, maxLines = 1)
}

@Composable
fun Field2(label: String, value: String?, selectable: Boolean = false) {
    if (value.isNullOrBlank()) return
    Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
        Text(label, Modifier.width(118.dp), color = Muted, style = MaterialTheme.typography.bodyMedium)
        val text = @Composable { Text(value, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold) }
        if (selectable) androidx.compose.foundation.text.selection.SelectionContainer(Modifier.weight(1f)) { text() } else Box(Modifier.weight(1f)) { text() }
    }
}

@Composable
fun Input(
    label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, error: String? = null, hint: String? = null, lines: Int = 1,
    keyboard: KeyboardOptions = KeyboardOptions.Default, visual: VisualTransformation = VisualTransformation.None, enabled: Boolean = true,
    leading: ImageVector? = null, trailing: (@Composable () -> Unit)? = null,
) = OutlinedTextField(
    value, onChange, modifier.fillMaxWidth(), label = { Text(label) }, isError = error != null, singleLine = lines == 1, minLines = lines, enabled = enabled,
    supportingText = (error ?: hint)?.let { { Text(it) } }, keyboardOptions = keyboard, visualTransformation = visual,
    leadingIcon = leading?.let { { Icon(it, null) } }, trailingIcon = trailing, shape = RoundedCornerShape(10.dp),
    colors = OutlinedTextFieldDefaults.colors(focusedContainerColor = Color.White, unfocusedContainerColor = Color.White, errorContainerColor = Color.White, disabledContainerColor = Color(0xFFEFF3F6)),
)

/** قائمة اختيار؛ [none] نص خيار «الكل» إن كان مسموحاً. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Select(label: String, options: List<Choice>, value: String?, onSelect: (String?) -> Unit, modifier: Modifier = Modifier, none: String? = null, error: String? = null, enabled: Boolean = true) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(open, { if (enabled) open = it }, modifier) {
        OutlinedTextField(
            options.find { it.key == value }?.label ?: none ?: "", {}, Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable), readOnly = true, enabled = enabled,
            label = { Text(label) }, singleLine = true, isError = error != null, supportingText = error?.let { { Text(it) } }, shape = RoundedCornerShape(10.dp),
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            colors = OutlinedTextFieldDefaults.colors(focusedContainerColor = Color.White, unfocusedContainerColor = Color.White, disabledContainerColor = Color(0xFFEFF3F6)),
        )
        ExposedDropdownMenu(open, { open = false }) {
            if (none != null) DropdownMenuItem({ Text(none) }, { onSelect(null); open = false })
            options.forEach { DropdownMenuItem({ Text(it.label) }, { onSelect(it.key); open = false }) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateInput(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, error: String? = null, optional: Boolean = false) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        Input(label, if (value.isEmpty()) "" else ltr(value), {}, error = error, trailing = {
            if (optional && value.isNotEmpty()) IconButton({ onChange("") }) { Icon(Icons.Outlined.Close, "مسح") }
            else Icon(Icons.Outlined.CalendarMonth, null)
        })
        Box(Modifier.matchParentSize().padding(end = if (optional && value.isNotEmpty()) 48.dp else 0.dp).clickable(onClickLabel = "اختيار $label") { open = true })
    }
    if (open) {
        val state = rememberDatePickerState(
            (value.takeIf { it.isNotEmpty() }?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: LocalDate.now()).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
            yearRange = 1950..LocalDate.now().year + 1,
        )
        DatePickerDialog({ open = false }, {
            TextButton({
                state.selectedDateMillis?.let { onChange(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) }
                open = false
            }) { Text("اختيار") }
        }, dismissButton = { TextButton({ open = false }) { Text("إلغاء") } }) { DatePicker(state, title = null) }
    }
}

/** تأكيد إجراء، مع حقل ملاحظة عند الحاجة. */
class Ask(val title: String, val text: String = "", val confirm: String, val note: String? = null, val required: Int = 0, val danger: Boolean = false, val extra: (@Composable () -> Unit)? = null, val action: (String) -> Unit)

@Composable
fun AskDialog(ask: Ask?, close: () -> Unit) {
    if (ask == null) return
    var note by rememberSaveable(ask) { mutableStateOf("") }
    AlertDialog(
        close, title = { Text(ask.title, style = MaterialTheme.typography.titleLarge) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (ask.text.isNotEmpty()) Text(ask.text)
                ask.extra?.invoke()
                if (ask.note != null) Input(ask.note, note, { note = it }, lines = 3)
            }
        },
        confirmButton = {
            Button({ close(); ask.action(note.trim()) }, enabled = note.trim().length >= ask.required, colors = ButtonDefaults.buttonColors(containerColor = if (ask.danger) Bad else Navy)) { Text(ask.confirm) }
        },
        dismissButton = { TextButton(close) { Text("إلغاء") } },
    )
}

@Composable
fun Big(text: String, icon: ImageVector? = null, modifier: Modifier = Modifier, enabled: Boolean = true, color: Color = Navy, onClick: () -> Unit) =
    Button(onClick, modifier.heightIn(min = 50.dp), enabled, shape = RoundedCornerShape(12.dp), colors = ButtonDefaults.buttonColors(containerColor = color)) {
        if (icon != null) { Icon(icon, null, Modifier.size(20.dp)); Spacer(Modifier.width(8.dp)) }
        Text(text, maxLines = 1)
    }

@Composable
fun Outline(text: String, icon: ImageVector? = null, modifier: Modifier = Modifier, enabled: Boolean = true, color: Color = Navy, onClick: () -> Unit) =
    OutlinedButton(onClick, modifier.heightIn(min = 50.dp), enabled, shape = RoundedCornerShape(12.dp), colors = ButtonDefaults.outlinedButtonColors(contentColor = color, containerColor = Color.White), border = BorderStroke(1.dp, color.copy(alpha = .4f)), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)) {
        if (icon != null) { Icon(icon, null, Modifier.size(20.dp)); Spacer(Modifier.width(8.dp)) }
        Text(text, maxLines = 1)
    }

/** جدول بسيط يُمرر أفقياً على الهواتف، وعموده الأول عريض. */
@Composable
fun DataTable(headers: List<String>, rows: List<List<String>>, first: Dp = 150.dp, other: Dp = 78.dp) {
    if (rows.isEmpty()) { Text("لا توجد بيانات", color = Muted); return }
    Column(Modifier.horizontalScroll(rememberScrollState())) {
        @Composable
        fun line(cells: List<String>, head: Boolean, shade: Boolean) = Row(Modifier.background(if (head) Navy else if (shade) Color(0xFFF3F7F9) else Color.White).padding(vertical = 7.dp)) {
            cells.forEachIndexed { i, s ->
                Text(s, Modifier.width(if (i == 0) first else other).padding(horizontal = 8.dp), color = if (head) Color.White else Ink, style = if (head) MaterialTheme.typography.labelMedium else MaterialTheme.typography.bodyMedium)
            }
        }
        line(headers, true, false)
        rows.forEachIndexed { i, r -> line(r, false, i % 2 == 1) }
    }
}

/** أعمدة لسلسلة واحدة: لون واحد، والقيمة تظهر عند لمس العمود. */
@Composable
fun BarChart(points: List<org.records.app.Point>, unit: String = "وثيقة") {
    val max = points.maxOfOrNull { it.value } ?: 0
    var selected by remember(points) { mutableStateOf(points.indices.lastOrNull { points[it].value > 0 }) }
    Text(
        selected?.let { "${ltr(points[it].label)}: ${points[it].value} $unit" } ?: "لا توجد حركة في هذه الفترة",
        style = MaterialTheme.typography.labelLarge, color = Ink,
    )
    Row(Modifier.fillMaxWidth().height(150.dp), Arrangement.spacedBy(2.dp), Alignment.Bottom) {
        points.forEachIndexed { i, p ->
            Box(
                Modifier.weight(1f).fillMaxHeight().clickable(onClickLabel = "عرض القيمة") { selected = i }.semantics { contentDescription = "${p.label}: ${p.value}" },
                Alignment.BottomCenter,
            ) {
                val h = if (max == 0 || p.value == 0) 2.dp else (140.dp * (p.value.toFloat() / max)).coerceAtLeast(5.dp)
                Box(Modifier.widthIn(max = 26.dp).fillMaxWidth().height(h).clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp))
                    .background(if (p.value == 0) Line else if (i == selected) Navy else Color(0xFF6FA8C1)))
            }
        }
    }
    HorizontalDivider(color = Line)
    if (points.size > 1) Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
        listOf(0, points.size / 2, points.size - 1).distinct().forEach { Text(ltr(points[it].label), style = MaterialTheme.typography.labelSmall, color = Muted) }
    }
}

@Composable
fun HBars(points: List<org.records.app.Point>, onClick: ((org.records.app.Point) -> Unit)? = null) {
    val max = points.maxOfOrNull { it.value }?.coerceAtLeast(1) ?: 1
    points.forEach { p ->
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).then(if (onClick != null) Modifier.clickable { onClick(p) } else Modifier).padding(vertical = 4.dp)) {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                Text(p.label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                Text("${p.value}", style = MaterialTheme.typography.labelLarge)
            }
            Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)).background(Color(0xFFEAF0F4))) {
                if (p.value > 0) Box(Modifier.fillMaxWidth(p.value.toFloat() / max).fillMaxHeight().clip(RoundedCornerShape(4.dp)).background(Teal))
            }
        }
    }
}
