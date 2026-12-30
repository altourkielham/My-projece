package org.records.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.content.edit
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec

class App : Application() {
    lateinit var store: Store private set

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        // نسخ المعاينة والتصدير المؤقتة لا تبقى على الجهاز
        File(cacheDir, "out").deleteRecursively()
        if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "تنبيهات الوثائق والمعاملات", NotificationManager.IMPORTANCE_DEFAULT))
    }

    companion object {
        const val CHANNEL = "records"
    }
}

/** إعدادات الجهاز. رمز الجلسة مشفر بمفتاح داخل Android Keystore. */
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("records", Context.MODE_PRIVATE)
    var server by mutableStateOf(prefs.getString("server", null)?.let(ServerAddress::parse)); private set
    var pin: String? = prefs.getString("pin", null); private set
    var token: String? = prefs.getString("token", null)?.let(::open); private set
    var me by mutableStateOf<Me?>(null)
    var constants by mutableStateOf<Constants?>(null)
    var info by mutableStateOf(Info(prefs.getString("name", null) ?: "نظام إدارة السجلات والوثائق", prefs.getString("logo", null) ?: "سجلات"))
        private set
    var signedIn by mutableStateOf(token != null); private set
    var expired by mutableStateOf(false)
    var api: Api? = build(); private set
    var lastSeen: String
        get() = prefs.getString("seen", "")!!
        set(v) = prefs.edit { putString("seen", v) }

    private fun build() = server?.let { s -> pin?.let { p -> Api(s, p, { token }, { endSession(true) }) } }

    fun saveServer(address: ServerAddress, fingerprint: String, code: String) {
        endSession(false)
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        prefs.edit {
            putString("server", address.toString()); putString("pin", fingerprint)
            putString("lock_salt", b64(salt)); putString("lock", b64(hash(code, salt)))
        }
        pin = fingerprint
        server = address
        api = build()
    }

    /** رمز يضعه مدير النظام كي لا يغيّر المستخدم عنوان الخادم. */
    fun checkLock(code: String): Boolean {
        val salt = prefs.getString("lock_salt", null) ?: return true
        return MessageDigest.isEqual(hash(code, unb64(salt)), unb64(prefs.getString("lock", "")!!))
    }

    fun saveInfo(i: Info) {
        prefs.edit { putString("name", i.system_name); putString("logo", i.logo_text) }
        info = i
    }

    fun startSession(r: LoginResult) {
        token = r.token
        prefs.edit { putString("token", seal(r.token)); remove("seen") }
        me = r.user
        expired = false
        signedIn = true
    }

    fun endSession(byServer: Boolean) {
        token = null
        prefs.edit { remove("token"); remove("seen") }
        me = null
        expired = byServer
        signedIn = false
    }

    private fun hash(code: String, salt: ByteArray) =
        SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1").generateSecret(PBEKeySpec(code.toCharArray(), salt, 60000, 256)).encoded

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("session", null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("session", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    private fun seal(text: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        return b64(c.iv) + "." + b64(c.doFinal(text.toByteArray()))
    }

    private fun open(text: String): String? = runCatching {
        val (iv, data) = text.split(".").map(::unb64)
        String(Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv)) }.doFinal(data))
    }.getOrNull()

    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)
    private fun unb64(s: String) = Base64.decode(s, Base64.NO_WRAP)
}

/** فحص دوري للتنبيهات الجديدة عندما يكون التطبيق مغلقاً. */
class NotifyWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val store = (applicationContext as App).store
        val api = store.api
        if (store.token == null || api == null) return Result.success()
        val page = try {
            api.get<Page<Note>>("notifications", mapOf("unread" to "1"), background = true)
        } catch (e: ApiException) {
            return Result.success()
        }
        val fresh = page.items.filter { it.created_at > store.lastSeen }
        page.items.maxOfOrNull { it.created_at }?.let { if (it > store.lastSeen) store.lastSeen = it }
        if (fresh.isNotEmpty()) show(applicationContext, fresh)
        return Result.success()
    }

    companion object {
        fun schedule(context: Context) = WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            "notify", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<NotifyWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints(NetworkType.CONNECTED)).build(),
        )

        fun cancel(context: Context) = WorkManager.getInstance(context).cancelUniqueWork("notify")

        private fun show(context: Context, notes: List<Note>) {
            if (Build.VERSION.SDK_INT >= 33 &&
                context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
            val open = PendingIntent.getActivity(context, 1, Intent(context, MainActivity::class.java).putExtra("open", "notes")
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            // العنوان والتفاصيل لا تظهر على شاشة القفل
            val text = if (notes.size == 1) notes[0].title else "لديك ${notes.size} تنبيهات جديدة"
            context.getSystemService(NotificationManager::class.java).notify(1, NotificationCompat.Builder(context, App.CHANNEL)
                .setSmallIcon(R.drawable.ic_notify).setColor(0xFF12405A.toInt()).setContentTitle(text)
                .setContentText("اضغط لفتح التنبيهات").setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setContentIntent(open).setAutoCancel(true).build())
        }
    }
}
