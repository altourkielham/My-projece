package org.records.app.ui

import android.os.Build
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.records.app.*
import org.records.app.R

@Composable
private fun Front(title: String, subtitle: String, content: @Composable ColumnScope.() -> Unit) = Surface(Modifier.fillMaxSize(), color = Navy) {
    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp), Arrangement.Center, Alignment.CenterHorizontally) {
        Image(painterResource(R.drawable.ic_mark), null, Modifier.size(104.dp))
        Text(title, color = Color.White, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
        Text(subtitle, color = Color(0xFFCFE0EA), style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
        Spacer(Modifier.height(20.dp))
        Card(Modifier.widthIn(max = 460.dp).fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(20.dp), Arrangement.spacedBy(12.dp), content = content)
        }
    }
}

@Composable
fun Secret(label: String, value: String, onChange: (String) -> Unit, error: String? = null, hint: String? = null, done: (() -> Unit)? = null, digits: Boolean = false) {
    var show by remember { mutableStateOf(false) }
    OutlinedTextField(
        value, onChange, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true, isError = error != null, supportingText = (error ?: hint)?.let { { Text(it) } },
        leadingIcon = { Icon(Icons.Outlined.Lock, null) }, shape = RoundedCornerShape(10.dp),
        visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = if (digits) KeyboardType.NumberPassword else KeyboardType.Password, imeAction = if (done != null) ImeAction.Done else ImeAction.Next),
        keyboardActions = KeyboardActions(onDone = { done?.invoke() }),
        trailingIcon = { IconButton({ show = !show }) { Icon(if (show) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility, if (show) "إخفاء" else "إظهار") } },
    )
}

/** إعداد عنوان الخادم: يقوم به مدير النظام مرة واحدة على كل جهاز. */
@Composable
fun ServerSetup(store: Store, cancel: (() -> Unit)? = null) {
    var text by rememberSaveable { mutableStateOf(store.server?.toString() ?: "") }
    var pin by rememberSaveable { mutableStateOf<String?>(null) }
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val address = ServerAddress.parse(text)
    fun attempt(block: suspend () -> Unit) {
        if (busy) return
        busy = true; error = null
        scope.launch { try { block() } catch (e: ApiException) { error = e.message } finally { busy = false } }
    }
    Front("إعداد الاتصال بالخادم", "يُدخل مدير النظام هذه البيانات مرة واحدة على كل جهاز") {
        val found = pin
        if (found == null) {
            Input("عنوان الخادم", text, { text = it; error = null }, error = error, leading = Icons.Outlined.Dns,
                hint = "مثال: 192.168.1.10 أو 192.168.1.10:8443", keyboard = KeyboardOptions(keyboardType = KeyboardType.Uri))
            Big("فحص الاتصال", Icons.Outlined.NetworkCheck, Modifier.fillMaxWidth(), !busy) {
                if (address == null) error = "العنوان غير صحيح" else attempt { pin = Tls.probe(address) }
            }
        } else {
            Text("بصمة شهادة الخادم", style = MaterialTheme.typography.titleMedium)
            Text(ltr(found.chunked(24).joinToString("\n") { it.trim(':') }), Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Color(0xFFEFF3F6)).padding(10.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
            Banner("قارنها بالبصمة التي ظهرت عند تثبيت الخادم. إن اختلفت فلا تتابع")
            Secret("رمز حماية الإعدادات", code, { code = it }, error, "6 أرقام على الأقل. يُطلب عند تغيير عنوان الخادم لاحقاً", digits = true)
            Big("البصمة مطابقة، اعتماد الخادم", Icons.Outlined.VerifiedUser, Modifier.fillMaxWidth(), !busy) {
                if (code.length < 6) error = "الرمز قصير"
                else attempt {
                    val info = Api(address!!, found, { null }).get<Info>("info")
                    if (info.app != "records-management") throw ApiException("هذا العنوان ليس خادم نظام السجلات")
                    store.saveServer(address, found, code)
                    store.saveInfo(info)
                    cancel?.invoke()
                }
            }
            TextButton({ pin = null; error = null }, Modifier.fillMaxWidth()) { Text("تغيير العنوان") }
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (cancel != null) TextButton(cancel, Modifier.fillMaxWidth()) { Text("إلغاء") }
    }
}

@Composable
fun LoginGate(store: Store) {
    var setup by rememberSaveable { mutableStateOf(false) }
    if (setup) ServerSetup(store) { setup = false } else Login(store) { setup = true }
}

@Composable
private fun Login(store: Store, setup: () -> Unit) {
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<Ask?>(null) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { runCatching { store.api!!.get<Info>("info") }.getOrNull()?.let(store::saveInfo) }
    fun login() {
        if (busy) return
        if (username.isBlank() || password.isEmpty()) { error = "أدخل اسم المستخدم وكلمة المرور"; return }
        busy = true; error = null
        scope.launch {
            try { store.startSession(store.api!!.post("auth/login", "username" to username.trim(), "password" to password, "device" to "${Build.MANUFACTURER} ${Build.MODEL}")) }
            catch (e: ApiException) { error = e.message; busy = false }
        }
    }
    AskDialog(ask) { ask = null }
    Front(store.info.system_name, "تسجيل الدخول إلى النظام") {
        if (store.expired) Banner("انتهت الجلسة، يرجى تسجيل الدخول من جديد")
        error?.let { Banner(it, Bad) }
        Input("اسم المستخدم", username, { username = it }, leading = Icons.Outlined.Person, keyboard = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next, autoCorrectEnabled = false))
        Secret("كلمة المرور", password, { password = it }, done = ::login)
        Big(if (busy) "جارٍ الدخول…" else "دخول", Icons.Outlined.Login, Modifier.fillMaxWidth(), !busy, onClick = ::login)
        TextButton({
            var typed by mutableStateOf("")
            ask = Ask("تغيير عنوان الخادم", "أدخل رمز حماية الإعدادات الذي وضعه مدير النظام", "متابعة", extra = { Secret("الرمز", typed, { typed = it }, digits = true) }) {
                if (store.checkLock(typed)) setup() else error = "رمز الإعدادات غير صحيح"
            }
        }, Modifier.fillMaxWidth()) { Icon(Icons.Outlined.Dns, null, Modifier.size(18.dp)); Spacer(Modifier.width(6.dp)); Text("الخادم: ${ltr(store.server.toString())}") }
    }
}

@Composable
fun PasswordForm(store: Store, done: () -> Unit) {
    var old by remember { mutableStateOf("") }
    var new by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var errors by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    errors["all"]?.let { Banner(it, Bad) }
    Secret("كلمة المرور الحالية", old, { old = it }, errors["current_password"])
    Secret("كلمة المرور الجديدة", new, { new = it }, errors["new_password"], "10 أحرف على الأقل تجمع بين الحروف والأرقام")
    Secret("تأكيد كلمة المرور الجديدة", again, { again = it }, errors["again"])
    Big("حفظ كلمة المرور", Icons.Outlined.Check, Modifier.fillMaxWidth(), !busy) {
        if (new != again) { errors = mapOf("again" to "الكلمتان غير متطابقتين"); return@Big }
        busy = true; errors = emptyMap()
        scope.launch {
            try {
                store.api!!.raw("POST", "auth/password", body = store.api!!.jsonBody("current_password" to old, "new_password" to new))
                store.me = store.api!!.get("auth/me")
                old = ""; new = ""; again = ""
                done()
            } catch (e: ApiException) { errors = e.error.fields.ifEmpty { mapOf("all" to e.message!!) } } finally { busy = false }
        }
    }
}

@Composable
fun ForcedPassword(store: Store) = Front("تغيير كلمة المرور", "كلمة المرور الحالية مؤقتة. اختر كلمة خاصة بك للمتابعة") {
    PasswordForm(store) {}
    TextButton({ store.endSession(false) }, Modifier.fillMaxWidth()) { Text("تسجيل الخروج") }
}
