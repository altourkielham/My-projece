package org.records.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.records.app.ui.*
import java.util.Locale

class MainActivity : ComponentActivity() {
    private var openNotes by mutableStateOf(false)

    override fun attachBaseContext(base: Context) {
        // العربية دائماً، بأرقام موحدة مع المستندات (0-9)
        val locale = Locale.forLanguageTag("ar-u-nu-latn")
        Locale.setDefault(locale)
        super.attachBaseContext(base.createConfigurationContext(Configuration(base.resources.configuration).apply { setLocale(locale) }))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.dark(Navy.toArgb()))
        openNotes = savedInstanceState == null && intent?.getStringExtra("open") == "notes"
        val store = (application as App).store
        setContent {
            RecordsTheme {
                when {
                    store.server == null -> ServerSetup(store)
                    !store.signedIn -> LoginGate(store)
                    else -> Session(store, openNotes) { openNotes = false }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.getStringExtra("open") == "notes") openNotes = true
    }
}

/** تحميل بيانات المستخدم وصلاحياته ثم فتح النظام. */
@Composable
private fun Session(store: Store, openNotes: Boolean, notesOpened: () -> Unit) {
    var error by remember { mutableStateOf<ApiException?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    val api = store.api ?: return
    LaunchedEffect(attempt) {
        error = null
        try {
            if (store.me == null) store.me = api.get("auth/me")
            if (store.constants == null) store.constants = api.get("constants")
        } catch (e: ApiException) { error = e }
    }
    val me = store.me
    when {
        error != null -> Surface(Modifier.fillMaxSize()) { ErrorBox(error!!) { attempt++ } }
        me == null || store.constants == null -> Surface(Modifier.fillMaxSize()) { Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() } }
        me.must_change_password -> ForcedPassword(store)
        else -> Shell(store, openNotes, notesOpened)
    }
}

private class MenuItem(val screen: Screen, val label: String, val icon: ImageVector, val badge: Int = 0)

private fun menu(me: Me, unread: Int): List<MenuItem> = buildList {
    val docs = me.has("view") && me.units.isNotEmpty()
    add(MenuItem(Screen.Home, "لوحة التحكم", Icons.Outlined.Dashboard))
    if (!me.district && (me.units.size > 1 || me.has("manage_units"))) add(MenuItem(Screen.Units, "المكاتب", Icons.Outlined.Apartment))
    if (docs) add(MenuItem(Screen.Registers(me.units.singleOrNull()?.id), if (me.district) "سجلات الناحية" else if (me.units.size == 1) "سجلات المكتب" else "السجلات", Icons.Outlined.MenuBook))
    if (me.submissions) {
        add(MenuItem(Screen.Submissions(), if (me.district) "المعاملات المرسلة" else "صندوق وارد النواحي", if (me.district) Icons.Outlined.Outbox else Icons.Outlined.MoveToInbox))
    }
    if (docs) {
        add(MenuItem(Screen.Documents("الوثائق قيد المراجعة", mapOf("status" to "under_review")), "الوثائق قيد المراجعة", Icons.Outlined.RateReview))
        add(MenuItem(Screen.Documents("الوثائق المعتمدة", mapOf("status" to "approved")), "الوثائق المعتمدة", Icons.Outlined.Verified))
        add(MenuItem(Screen.Archive, if (me.district) "الأرشيف" else "الأرشيف المركزي", Icons.Outlined.Inventory2))
        add(MenuItem(Screen.Search, "البحث", Icons.Outlined.Search))
        add(MenuItem(Screen.Statistics, "الإحصائيات والتقارير", Icons.Outlined.BarChart))
    }
    if (me.exchange || me.has("manage_system")) add(MenuItem(Screen.Exchange, "تبادل الحزم المشفرة", Icons.Outlined.EnhancedEncryption))
    if (me.has("manage_users")) add(MenuItem(Screen.Users, "المستخدمون والصلاحيات", Icons.Outlined.ManageAccounts))
    if (me.has("view_audit")) add(MenuItem(Screen.Audit, "سجل العمليات", Icons.Outlined.History))
    if (me.has("manage_system")) add(MenuItem(Screen.System, "الإعدادات والنسخ الاحتياطي", Icons.Outlined.Settings))
    add(MenuItem(Screen.Notes, "التنبيهات", Icons.Outlined.Notifications, unread))
    add(MenuItem(Screen.Account, "حسابي", Icons.Outlined.AccountCircle))
}

@Composable
private fun Shell(store: Store, openNotes: Boolean, notesOpened: () -> Unit) {
    val context = LocalContext.current
    val nav = rememberSaveable(saver = Saver({ it.save() }, { Nav.restore(it) })) { Nav(listOf(Screen.Home)) }
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    var lastError by remember { mutableStateOf(false) }
    val ui = remember(nav) {
        Ui(store, nav, scope) { text, error ->
            lastError = error
            snack.currentSnackbarData?.dismiss()
            scope.launch { snack.showSnackbar(text, duration = if (error) SnackbarDuration.Long else SnackbarDuration.Short) }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) {
        NotifyWorker.schedule(context)
        if (Build.VERSION.SDK_INT >= 33) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        ui.unread = store.me?.unread ?: 0
        while (true) {
            delay(60_000)
            // تحديث العداد والصلاحيات بهدوء؛ الفشل هنا لا يقاطع عمل المستخدم
            runCatching { store.api?.get<Me>("auth/me", background = true) }.getOrNull()?.let { if (store.signedIn) { store.me = it; ui.unread = it.unread } }
        }
    }
    LaunchedEffect(openNotes) { if (openNotes) { nav.root(Screen.Notes); notesOpened() } }
    val me = store.me ?: return
    val drawer = rememberDrawerState(DrawerValue.Closed)
    BackHandler(nav.stack.size > 1 && !drawer.isOpen) { nav.back() }
    BackHandler(drawer.isOpen) { scope.launch { drawer.close() } }

    val side = @Composable {
        Side(store, me, menu(me, ui.unread), nav.stack.getOrNull(1)?.screen ?: Screen.Home, {
            scope.launch { drawer.close() }
            nav.root(it)
        }) {
            ui.run("جارٍ تسجيل الخروج…") {
                runCatching { ui.api.raw("POST", "auth/logout", body = ui.api.jsonBody()) }
                NotifyWorker.cancel(context)
                store.endSession(false)
            }
        }
    }
    val screens = rememberSaveableStateHolder()
    val body = @Composable {
        AnimatedContent(nav.current, transitionSpec = { fadeIn() togetherWith fadeOut() }, contentKey = { it.id }, label = "page") { entry ->
            screens.SaveableStateProvider(entry.id) { CompositionLocalProvider(LocalEntry provides entry) { Show(entry.screen) } }
        }
    }
    CompositionLocalProvider(LocalUi provides ui) {
        Box(Modifier.fillMaxSize()) {
            BoxWithConstraints {
                if (maxWidth >= 840.dp) Row { Surface(Modifier.width(290.dp).fillMaxHeight(), color = Color.White, shadowElevation = 2.dp) { side() }; Box(Modifier.weight(1f)) { body() } }
                else ModalNavigationDrawer({ ModalDrawerSheet(Modifier.width(300.dp), drawerContainerColor = Color.White, windowInsets = WindowInsets(0)) { side() } }, drawerState = drawer) {
                    CompositionLocalProvider(LocalMenu provides { scope.launch { drawer.open() } }) { body() }
                }
            }
            SnackbarHost(snack, Modifier.align(Alignment.BottomCenter).safeDrawingPadding().padding(12.dp)) {
                Snackbar(it, containerColor = if (lastError) Bad else Good, contentColor = Color.White)
            }
            ui.busy?.let { Busy(it) }
        }
    }
}

@Composable
fun Busy(text: String) = androidx.compose.ui.window.Dialog({}) {
    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Row(Modifier.padding(24.dp), Arrangement.spacedBy(18.dp), Alignment.CenterVertically) { CircularProgressIndicator(Modifier.size(30.dp)); Text(text) }
    }
}

@Composable
private fun Side(store: Store, me: Me, items: List<MenuItem>, current: Screen, go: (Screen) -> Unit, logout: () -> Unit) = LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
    item {
        Column(Modifier.fillMaxWidth().background(Navy).statusBarsPadding().padding(20.dp), Arrangement.spacedBy(3.dp)) {
            Text(store.info.logo_text, color = Color.White, style = MaterialTheme.typography.displaySmall)
            Text(store.info.system_name, color = Color(0xFFCFE0EA), style = MaterialTheme.typography.bodySmall)
            Spacer(Modifier.height(10.dp))
            Text(me.full_name, color = Color.White, style = MaterialTheme.typography.titleMedium)
            Text("${me.role_label} – ${me.unit.name}", color = Color(0xFFF0D9A8), style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(8.dp))
    }
    items(items) { m ->
        NavigationDrawerItem(
            { Text(m.label, style = MaterialTheme.typography.titleSmall) }, m.screen == current, { go(m.screen) }, Modifier.padding(horizontal = 10.dp).height(48.dp),
            icon = { Icon(m.icon, null) }, badge = { if (m.badge > 0) Badge { Text("${m.badge}") } },
            colors = NavigationDrawerItemDefaults.colors(selectedContainerColor = MaterialTheme.colorScheme.primaryContainer, unselectedContainerColor = Color.Transparent),
        )
    }
    item {
        HorizontalDivider(Modifier.padding(vertical = 8.dp), color = Line)
        NavigationDrawerItem({ Text("تسجيل الخروج", color = Bad, style = MaterialTheme.typography.titleSmall) }, false, logout, Modifier.padding(horizontal = 10.dp).height(48.dp), icon = { Icon(Icons.AutoMirrored.Outlined.Logout, null, tint = Bad) },
            colors = NavigationDrawerItemDefaults.colors(unselectedContainerColor = Color.Transparent))
        Spacer(Modifier.height(16.dp))
    }
}

@Composable
private fun Show(s: Screen) = when (s) {
    Screen.Home -> HomeScreen()
    Screen.Units -> UnitsScreen()
    is Screen.Registers -> RegistersScreen(s)
    is Screen.Documents -> DocumentsScreen(s)
    is Screen.Document -> DocumentScreen(s.id)
    is Screen.DocumentForm -> DocumentFormScreen(s)
    is Screen.Version -> VersionScreen(s)
    is Screen.Preview -> PreviewScreen(s)
    is Screen.FileText -> FileTextScreen(s)
    is Screen.Submissions -> SubmissionsScreen(s)
    is Screen.Submission -> SubmissionScreen(s.id)
    Screen.Archive -> ArchiveScreen()
    Screen.Search -> SearchScreen()
    Screen.Statistics -> StatisticsScreen()
    Screen.Users -> UsersScreen()
    is Screen.UserForm -> UserFormScreen(s.id)
    Screen.Audit -> AuditScreen()
    Screen.Notes -> NotesScreen()
    Screen.Exchange -> ExchangeScreen()
    Screen.System -> SystemScreen()
    Screen.Account -> AccountScreen()
}
