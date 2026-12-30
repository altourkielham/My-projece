package org.records.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.records.app.Api
import org.records.app.ApiException
import org.records.app.Me
import org.records.app.Page
import org.records.app.Store

@Serializable
sealed interface Screen {
    @Serializable data object Home : Screen
    @Serializable data object Units : Screen
    @Serializable data class Registers(val unit: String? = null, val name: String? = null) : Screen
    @Serializable data class Documents(val title: String, val filter: Map<String, String> = emptyMap(), val addType: String? = null) : Screen
    @Serializable data class Document(val id: String) : Screen
    @Serializable data class DocumentForm(val id: String? = null, val unit: String? = null, val type: String? = null) : Screen
    @Serializable data class Version(val id: String, val number: Int) : Screen
    @Serializable data class Preview(val path: String, val name: String, val print: String? = null, val download: String? = null) : Screen
    @Serializable data class FileText(val id: String, val name: String, val editable: Boolean) : Screen
    @Serializable data class Submissions(val status: String = "") : Screen
    @Serializable data class Submission(val id: String) : Screen
    @Serializable data object Archive : Screen
    @Serializable data object Search : Screen
    @Serializable data object Statistics : Screen
    @Serializable data object Users : Screen
    @Serializable data class UserForm(val id: String? = null) : Screen
    @Serializable data object Audit : Screen
    @Serializable data object Notes : Screen
    @Serializable data object Exchange : Screen
    @Serializable data object System : Screen
    @Serializable data object Account : Screen
}

@Stable
class Entry(val id: Int, val screen: Screen) {
    /** بيانات الصفحة تبقى ما دامت في مسار التنقل، فيعود المستخدم إلى القائمة كما تركها. */
    val cache = HashMap<String, Any>()
}

@Stable
class Nav(start: List<Screen>) {
    private var next = 0
    val stack = mutableStateListOf<Entry>().apply { addAll(start.map(::entry)) }
    private fun entry(s: Screen) = Entry(next++, s)
    val current get() = stack.last()
    /** هل الصفحة الثانية في المسار فُتحت من القائمة الجانبية (تعرض زر القائمة) أم من داخل صفحة (تعرض الرجوع). */
    var fromMenu by mutableStateOf(true); private set
    fun go(s: Screen) { if (stack.size == 1) fromMenu = false; stack.add(entry(s)) }
    fun back() { if (stack.size > 1) stack.removeAt(stack.lastIndex) }
    fun replace(s: Screen) { stack[stack.lastIndex] = entry(s) }

    /** من القائمة الجانبية: الرئيسية تبقى أسفل المسار دائماً. */
    fun root(s: Screen) {
        if (s == Screen.Home) while (stack.size > 1) stack.removeAt(stack.lastIndex)
        else { fromMenu = true; stack.add(entry(s)); while (stack.size > 2) stack.removeAt(1) }
    }
    fun save() = json.encodeToString(stack.map { it.screen })

    companion object {
        private val json = Json { classDiscriminator = "#screen" }
        fun restore(s: String) = Nav(json.decodeFromString<List<Screen>>(s))
    }
}

/** حالة مشتركة لكل الصفحات: تنفيذ العمليات والرسائل. */
@Stable
class Ui(val store: Store, val nav: Nav, private val scope: CoroutineScope, private val toast: suspend (String, Boolean) -> Unit) {
    var busy by mutableStateOf<String?>(null); private set
    var unread by mutableIntStateOf(0)
    val api: Api get() = store.api!!
    val me: Me get() = store.me!!

    fun message(text: String, error: Boolean = false) { scope.launch { toast(text, error) } }

    /** لا تظهر رسالة النجاح إلا بعد تأكيد الخادم؛ والتنفيذ واحد في كل مرة منعاً للضغط المكرر. */
    fun run(label: String = "جارٍ التنفيذ…", success: String? = null, onError: (ApiException) -> Boolean = { false }, block: suspend () -> Unit) {
        if (busy != null) return
        busy = label
        scope.launch {
            var failure: ApiException? = null
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                failure = e
            } catch (e: Exception) {
                failure = ApiException(if (e is java.io.IOException || e is SecurityException) "تعذرت قراءة الملف أو كتابته على الجهاز" else "حدث خطأ غير متوقع")
            } finally {
                busy = null
            }
            if (failure == null) success?.let { toast(it, false) }
            else if (store.signedIn && !onError(failure)) toast(failure.message!!, true)
        }
    }
}

val LocalUi = staticCompositionLocalOf<Ui> { error("no ui") }
val LocalEntry = staticCompositionLocalOf<Entry> { error("no entry") }

@Stable
class Loader<T : Any> {
    var value by mutableStateOf<T?>(null)
    var error by mutableStateOf<ApiException?>(null)
    var loading by mutableStateOf(false)
    var tick by mutableIntStateOf(0); private set
    fun reload() { tick++ }

    suspend fun load(block: suspend () -> T) {
        loading = true
        try {
            value = block()
            error = null
        } catch (e: ApiException) {
            error = e
        } finally {
            loading = false
        }
    }
}

/** تحميل مع عرض آخر نسخة ريثما يصل التحديث عند العودة إلى الصفحة. */
@Composable
fun <T : Any> rememberLoad(key: String, block: suspend () -> T): Loader<T> {
    val entry = LocalEntry.current
    @Suppress("UNCHECKED_CAST")
    val loader = entry.cache.getOrPut("load:$key") { Loader<T>() } as Loader<T>
    LaunchedEffect(loader, loader.tick) { loader.load(block) }
    return loader
}

@Stable
class Pager<T : Any> {
    val items = mutableStateListOf<T>()
    var total by mutableIntStateOf(-1)
    var counts by mutableStateOf<Map<String, Int>>(emptyMap())
    var page by mutableIntStateOf(1)
    var pages by mutableIntStateOf(1)
    var error by mutableStateOf<ApiException?>(null)
    var loading by mutableStateOf(false)
    var tick by mutableIntStateOf(0); private set
    fun reload() { tick++ }
    fun more() { if (!loading && error == null && page < pages) page++ }

    /** يعيد تحميل كل الصفحات المعروضة كي لا تتكرر الصفوف أو تضيع إن تغيرت البيانات. */
    suspend fun load(upTo: Int, fetch: suspend (Int) -> Page<T>) {
        loading = true
        try {
            if (total >= 0 && upTo > 1 && loaded == upTo - 1) {
                val p = fetch(upTo)
                items += p.items
                apply(p)
            } else {
                val all = ArrayList<T>()
                var last: Page<T>
                var i = 1
                do { last = fetch(i); all += last.items; i++ } while (i <= minOf(upTo, last.pages))
                items.clear()
                items += all
                apply(last)
            }
            loaded = upTo
            error = null
        } catch (e: ApiException) {
            error = e
        } finally {
            loading = false
        }
    }

    private var loaded = 0
    private fun apply(p: Page<T>) { total = p.total; pages = p.pages; counts = p.counts }
}

@Composable
fun <T : Any> rememberPager(key: String, fetch: suspend (Int) -> Page<T>): Pager<T> {
    val entry = LocalEntry.current
    @Suppress("UNCHECKED_CAST")
    val pager = entry.cache.getOrPut("page:$key") { Pager<T>() } as Pager<T>
    LaunchedEffect(pager, pager.tick, pager.page) { pager.load(pager.page, fetch) }
    return pager
}
