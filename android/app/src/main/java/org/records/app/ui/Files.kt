package org.records.app.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.records.app.Upload
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream

private val TYPES = mapOf(
    "pdf" to "application/pdf", "doc" to "application/msword", "xls" to "application/vnd.ms-excel",
    "docx" to "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx" to "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "png" to "image/png", "webp" to "image/webp",
)
val UPLOAD_TYPES = TYPES.values.distinct().toTypedArray()

fun tempFile(context: Context, name: String): File =
    File(context.cacheDir, "out/${System.nanoTime()}").apply { mkdirs() }.let { File(it, name.replace(Regex("[/\\\\:*?\"<>|]"), "_").takeLast(120)) }

fun shareUri(context: Context, f: File): Uri = FileProvider.getUriForFile(context, "${context.packageName}.files", f)

fun readable(context: Context, uri: Uri): Upload {
    var name = "ملف"
    var size = -1L
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
        if (it.moveToFirst()) { name = it.getString(0) ?: name; if (!it.isNull(1)) size = it.getLong(1) }
    }
    if ('.' !in name) TYPES.entries.find { it.value == context.contentResolver.getType(uri) }?.let { name += "." + it.key }
    return Upload(name, size) { context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException() }
}

/** تنزيل من الخادم ثم سؤال المستخدم: حفظ في الجهاز أم فتح مباشر. */
class Downloads(val fetch: (name: String, block: suspend () -> ByteArray) -> Unit)

@Composable
fun rememberDownloads(): Downloads {
    val ui = LocalUi.current
    val context = LocalContext.current
    var path by rememberSaveable { mutableStateOf<String?>(null) }
    var ask by rememberSaveable { mutableStateOf(false) }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val src = path?.let(::File)
        if (uri != null && src != null) ui.run("جارٍ الحفظ…", "تم حفظ الملف في الجهاز") {
            withContext(Dispatchers.IO) { context.contentResolver.openOutputStream(uri)!!.use { out -> src.inputStream().use { it.copyTo(out) } } }
        }
    }
    if (ask && path != null) {
        val file = File(path!!)
        AlertDialog({ ask = false }, title = { Text("الملف جاهز") }, text = { Text("\u2068${file.name}\u2069") },
            confirmButton = { TextButton({ ask = false; save.launch(file.name) }) { Text("حفظ في الجهاز") } },
            dismissButton = {
                TextButton({
                    ask = false
                    val intent = Intent(Intent.ACTION_VIEW).setDataAndType(shareUri(context, file), TYPES[file.extension.lowercase()] ?: "application/octet-stream").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    try { context.startActivity(intent) } catch (e: ActivityNotFoundException) { ui.message("لا يوجد تطبيق على الجهاز يفتح هذا النوع. اختر الحفظ", true) }
                }) { Text("فتح") }
            })
    }
    return remember(ui) {
        Downloads { name, block ->
            ui.run("جارٍ تجهيز الملف…") {
                val bytes = block()
                val f = tempFile(context, name)
                withContext(Dispatchers.IO) { f.writeBytes(bytes) }
                path = f.path
                ask = true
            }
        }
    }
}

fun printPdf(context: Context, name: String, bytes: ByteArray) {
    val adapter = object : PrintDocumentAdapter() {
        override fun onLayout(old: PrintAttributes?, new: PrintAttributes?, signal: CancellationSignal?, callback: LayoutResultCallback, extras: Bundle?) {
            if (signal?.isCanceled == true) callback.onLayoutCancelled()
            else callback.onLayoutFinished(PrintDocumentInfo.Builder(name).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(), old != new)
        }
        override fun onWrite(pages: Array<out PageRange>?, dest: ParcelFileDescriptor, signal: CancellationSignal?, callback: WriteResultCallback) {
            try {
                FileOutputStream(dest.fileDescriptor).use { it.write(bytes) }
                callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
            } catch (e: java.io.IOException) { callback.onWriteFailed(null) }
        }
    }
    (context.getSystemService(Context.PRINT_SERVICE) as PrintManager).print(name, adapter, null)
}
