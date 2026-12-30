package org.records.app

import android.annotation.SuppressLint
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonArray
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager

/** خطأ برسالة عربية جاهزة للعرض. */
class ApiException(message: String, val status: Int = 0, val code: String = "", val error: ApiError = ApiError()) : IOException(message) {
    val offline get() = status == 0
}

data class ServerAddress(val host: String, val port: Int) {
    override fun toString() = "$host:$port"

    companion object {
        const val DEFAULT_PORT = 8443

        /** يقبل «192.168.1.10» أو «records.local:8443» أو رابط https كاملاً. */
        fun parse(text: String): ServerAddress? {
            val s = text.trim().map { if (it in '٠'..'٩') '0' + (it - '٠') else it }.joinToString("")
                .removePrefix("https://").trimEnd('/')
            val m = Regex("([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\\d{1,5}))?").matchEntire(s) ?: return null
            val port = m.groupValues[2].ifEmpty { "$DEFAULT_PORT" }.toInt()
            if (port !in 1..65535 || m.groupValues[1].let { it.all { c -> c.isDigit() || c == '.' } && !validIp(it) }) return null
            return ServerAddress(m.groupValues[1], port)
        }

        private fun validIp(s: String) = s.split('.').let { p -> p.size == 4 && p.all { it.isNotEmpty() && it.length <= 3 && it.toInt() <= 255 } }
    }
}

object Tls {
    fun fingerprint(cert: X509Certificate): String =
        MessageDigest.getInstance("SHA-256").digest(cert.encoded).joinToString(":") { "%02X".format(it) }

    /**
     * الخادم المحلي يستخدم شهادة خاصة به لا تعرفها الأجهزة؛ لذلك يثق التطبيق بشهادة واحدة فقط
     * هي التي طابق مدير النظام بصمتها عند الإعداد، ويرفض أي شهادة سواها.
     */
    @SuppressLint("CustomX509TrustManager")
    class Pinned(private val pin: String) : X509TrustManager {
        override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = throw CertificateException()
        override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
            val leaf = chain?.firstOrNull() ?: throw CertificateException("no certificate")
            if (fingerprint(leaf) != pin) throw CertificateException("fingerprint mismatch")
        }
        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }

    /** قراءة بصمة الشهادة فقط: يُقطع الاتصال قبل إرسال أي بيانات. */
    suspend fun probe(address: ServerAddress): String = withContext(Dispatchers.IO) {
        var seen: X509Certificate? = null
        val spy = @SuppressLint("CustomX509TrustManager") object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = throw CertificateException()
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                seen = chain?.firstOrNull()
                throw CertificateException("probe only")
            }
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        val ctx = SSLContext.getInstance("TLS").apply { init(null, arrayOf(spy), null) }
        try {
            Socket().use { raw ->
                raw.connect(InetSocketAddress(address.host, address.port), 8000)
                raw.soTimeout = 15000
                (ctx.socketFactory.createSocket(raw, address.host, address.port, true) as SSLSocket).startHandshake()
            }
        } catch (e: IOException) {
            if (seen == null) throw ApiException("تعذر الوصول إلى الخادم على العنوان $address. تأكد من العنوان ومن اتصال الجهاز بالشبكة نفسها")
        }
        fingerprint(seen ?: throw ApiException("لم يقدّم الخادم شهادة أمان"))
    }
}

/** ملف للرفع يُقرأ على دفعات من مصدره. */
class Upload(val name: String, val size: Long, val open: () -> InputStream)

class Api(private val address: ServerAddress, pin: String, private val token: () -> String?, private val onExpired: () -> Unit = {}) {
    val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
    private val client = Tls.Pinned(pin).let { trust ->
        OkHttpClient.Builder()
            .sslSocketFactory(SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }.socketFactory, trust)
            // مطابقة البصمة الكاملة أقوى من مطابقة الاسم، وتبقى صالحة عند الوصول بعنوان IP
            .hostnameVerifier { _, _ -> true }
            .followRedirects(false)
            .connectTimeout(10, TimeUnit.SECONDS).readTimeout(180, TimeUnit.SECONDS).writeTimeout(120, TimeUnit.SECONDS)
            .build()
    }

    private fun url(path: String, query: Map<String, String?>): HttpUrl = HttpUrl.Builder().scheme("https").host(address.host).port(address.port)
        .addPathSegments("api/$path").apply { query.forEach { (k, v) -> if (!v.isNullOrBlank()) addQueryParameter(k, v) } }.build()

    class Raw(val bytes: ByteArray, val headers: Map<String, String>)

    suspend fun raw(method: String, path: String, query: Map<String, String?> = emptyMap(), body: RequestBody? = null, background: Boolean = false): Raw =
        withContext(Dispatchers.IO) {
            val request = Request.Builder().url(url(path, query)).method(method, body).apply {
                token()?.let { header("Authorization", "Bearer $it") }
                if (background) header("X-Background", "1")
            }.build()
            try {
                client.newCall(request).execute().use { r ->
                    val bytes = r.body?.bytes() ?: ByteArray(0)
                    if (!r.isSuccessful) throw failure(r.code, bytes)
                    Raw(bytes, r.headers.names().associate { it.lowercase() to (r.header(it) ?: "") })
                }
            } catch (e: ApiException) {
                if (e.status == 401 && token() != null) onExpired()
                throw e
            } catch (e: SSLException) {
                throw ApiException("شهادة الخادم لا تطابق البصمة المعتمدة. لم يُرسل أي شيء. راجع مدير النظام")
            } catch (e: IOException) {
                throw ApiException(
                    if (method == "GET") "تعذر الاتصال بالخادم. تحقق من الشبكة ثم أعد المحاولة"
                    else "انقطع الاتصال بالخادم ولم يصل تأكيد الحفظ. بياناتك باقية على الشاشة، أعد المحاولة عند عودة الاتصال",
                )
            }
        }

    private fun failure(status: Int, bytes: ByteArray): ApiException {
        val e = runCatching { json.decodeFromString(ApiError.serializer(), bytes.decodeToString()) }.getOrDefault(ApiError())
        return ApiException(e.message.ifEmpty { "استجابة غير متوقعة من الخادم ($status)" }, status, e.code, e)
    }

    suspend inline fun <reified T> get(path: String, query: Map<String, String?> = emptyMap(), background: Boolean = false): T =
        json.decodeFromString(raw("GET", path, query, background = background).bytes.decodeToString())

    suspend inline fun <reified T> send(method: String, path: String, vararg data: Pair<String, Any?>): T =
        json.decodeFromString(raw(method, path, body = jsonBody(*data)).bytes.decodeToString())

    suspend inline fun <reified T> post(path: String, vararg data: Pair<String, Any?>): T = send("POST", path, *data)

    fun jsonBody(vararg data: Pair<String, Any?>): RequestBody = toJson(mapOf(*data)).toString().toRequestBody("application/json".toMediaType())

    suspend inline fun <reified T> upload(path: String, file: Upload, noinline progress: (Float) -> Unit = {}): T =
        json.decodeFromString(raw("POST", path, body = multipart(file, progress)).bytes.decodeToString())

    fun multipart(file: Upload, progress: (Float) -> Unit): RequestBody {
        val content = object : RequestBody() {
            override fun contentType() = "application/octet-stream".toMediaType()
            override fun contentLength() = if (file.size > 0) file.size else -1
            override fun isOneShot() = true
            override fun writeTo(sink: BufferedSink) {
                file.open().use { input ->
                    val buf = ByteArray(64 * 1024)
                    var done = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        sink.write(buf, 0, n)
                        done += n
                        if (file.size > 0) progress((done.toFloat() / file.size).coerceIn(0f, 1f))
                    }
                }
            }
        }
        // الاسم العربي يُرسل كما هو بترميز UTF-8
        return MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("file", file.name, content).build()
    }

    companion object {
        fun toJson(v: Any?): JsonElement = when (v) {
            null -> JsonNull
            is JsonElement -> v
            is Boolean -> JsonPrimitive(v)
            is Number -> JsonPrimitive(v)
            is Map<*, *> -> JsonObject(v.entries.associate { (k, x) -> k.toString() to toJson(x) })
            is Iterable<*> -> JsonArray(v.map(::toJson))
            else -> JsonPrimitive(v.toString())
        }
    }
}
