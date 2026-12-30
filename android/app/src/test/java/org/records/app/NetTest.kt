package org.records.app

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.records.app.ui.Nav
import org.records.app.ui.Screen
import java.io.ByteArrayInputStream

class NetTest {
    private val cert = HeldCertificate.Builder().commonName("192.168.1.10").build()
    private val server = MockWebServer()
    private val address get() = ServerAddress(server.hostName, server.port)
    private var expired = 0
    private fun api(pin: String = Tls.fingerprint(cert.certificate), token: String? = "T") = Api(address, pin, { token }, { expired++ })

    @Before fun start() {
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(cert).build().sslSocketFactory(), false)
        server.start()
    }
    @After fun stop() = server.shutdown()

    private fun failure(block: suspend () -> Unit): ApiException = try {
        runBlocking { block() }
        throw AssertionError("expected failure")
    } catch (e: ApiException) { e }

    @Test fun `address parsing`() {
        assertEquals(ServerAddress("192.168.1.10", 8443), ServerAddress.parse(" 192.168.1.10 "))
        assertEquals(ServerAddress("192.168.1.10", 9000), ServerAddress.parse("https://١٩٢.١٦٨.١.١٠:9000/"))
        assertEquals(ServerAddress("records.local", 8443), ServerAddress.parse("records.local"))
        listOf("", "192.168.1", "192.168.1.999", "a b", "host:99999", "host/path", "http://x").forEach { assertNull(it, ServerAddress.parse(it)) }
    }

    @Test fun `probe reads fingerprint without sending a request`() {
        assertEquals(Tls.fingerprint(cert.certificate), runBlocking { Tls.probe(address) })
        assertEquals(0, server.requestCount)
    }

    @Test fun `pinned server is trusted and token is sent`() {
        server.enqueue(MockResponse().setBody("""{"system_name":"س","logo_text":"ل","extra":1}"""))
        assertEquals("س", runBlocking { api().get<Info>("info", mapOf("q" to "بحث", "skip" to "")) }.system_name)
        val r = server.takeRequest()
        assertEquals("Bearer T", r.getHeader("Authorization"))
        assertEquals("بحث", r.requestUrl!!.queryParameter("q"))
        assertNull(r.requestUrl!!.queryParameter("skip"))
    }

    @Test fun `any other certificate is refused before the token leaves the device`() {
        val other = HeldCertificate.Builder().commonName("192.168.1.10").build()
        val e = failure { api(Tls.fingerprint(other.certificate)).get<Info>("info") }
        assertTrue(e.message!!.contains("شهادة الخادم"))
        assertEquals(0, server.requestCount)
    }

    @Test fun `lost connection during save never reports success`() {
        val a = api()
        server.shutdown()
        val e = failure { a.post<Doc>("documents", "title" to "x") }
        assertTrue(e.offline && e.message!!.contains("لم يصل تأكيد الحفظ"))
    }

    @Test fun `server errors keep arabic message and fields`() {
        server.enqueue(MockResponse().setResponseCode(409).setBody("""{"message":"الرقم مستخدم","code":"duplicate_ref","fields":{"ref_number":"مكرر"},"document_id":"1"}"""))
        val e = failure { api().post<Doc>("documents") }
        assertEquals("الرقم مستخدم", e.message); assertEquals("duplicate_ref", e.code); assertEquals("مكرر", e.error.fields["ref_number"])
        server.enqueue(MockResponse().setResponseCode(502).setBody("<html>"))
        assertEquals(502, failure { api().get<Info>("info") }.status)
        assertEquals(0, expired)
    }

    @Test fun `expired session is reported once and failed login is not`() {
        server.enqueue(MockResponse().setResponseCode(401).setBody("{}"))
        failure { api().get<Info>("info") }
        assertEquals(1, expired)
        server.enqueue(MockResponse().setResponseCode(401).setBody("{}"))
        failure { api(token = null).get<Info>("info") }
        assertEquals(1, expired)
    }

    @Test fun `upload keeps arabic file name and bytes`() {
        server.enqueue(MockResponse().setBody("""{"id":"1","name":"n","ext":"pdf","size":3}"""))
        var last = 0f
        runBlocking { api().upload<FileRef>("attachments", Upload("تقرير.pdf", 3) { ByteArrayInputStream(byteArrayOf(1, 2, 3)) }) { last = it } }
        assertTrue(server.takeRequest().body.readUtf8().contains("filename=\"تقرير.pdf\""))
        assertEquals(1f, last)
    }

    @Test fun `navigation stack survives process death`() {
        val nav = Nav(listOf(Screen.Home))
        nav.root(Screen.Documents("سجل", mapOf("doc_type" to "report"), "report"))
        nav.go(Screen.DocumentForm(unit = "u"))
        assertEquals(nav.stack.map { it.screen }, Nav.restore(nav.save()).stack.map { it.screen })
        nav.root(Screen.Archive)
        assertEquals(listOf(Screen.Home, Screen.Archive), nav.stack.map { it.screen })
        nav.root(Screen.Home)
        assertEquals(1, nav.stack.size)
    }
}
