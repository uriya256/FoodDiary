package com.uriya.fooddiary

import android.content.Context
import android.content.Intent
import android.util.Base64
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.widget.Toast
import java.io.File
import org.json.JSONArray

/** Methods the web page can call as window.Android.xxx(...) */
class Bridge(private val act: MainActivity) {

    private val prefs = act.getSharedPreferences("diary", Context.MODE_PRIVATE)
    private val backupLock = Any()
    /** A backup file that was written to its end: JSON that opens with { and closes with }. */
    private fun looksWhole(f: File): Boolean = try {
        val t = f.readText(Charsets.UTF_8).trim()
        t.length > 2 && t.startsWith("{") && t.endsWith("}")
    } catch (_: Exception) { false }

    @JavascriptInterface
    fun isApp(): Boolean = true

    // ---------- progress photos: files in a folder that Android never backs up and never moves to another phone ----------
    private val progName = Regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}_[a-z0-9]{4,24}(_t)?[.]jpg$")
    private fun progDir(): File = File(act.noBackupFilesDir, "progress").apply { mkdirs() }
    /** Only names of the expected shape are files of ours; anything else (a path, another folder) is refused. */
    private fun progFile(name: String): File? = if (progName.matches(name)) File(progDir(), name) else null

    /** The photos that are kept: a JSON list of file names, such as "2026-12-24_k3j2h1.jpg". */
    @JavascriptInterface
    fun progList(): String {
        return try {
            val names = progDir().list()?.filter { progName.matches(it) }?.sorted() ?: emptyList()
            JSONArray(names).toString()
        } catch (e: Throwable) { "[]" }
    }

    /** Writes a photo (base64 JPEG). True when the whole file was written. */
    @JavascriptInterface
    fun progSave(name: String, b64: String): Boolean {
        return try {
            val f = progFile(name)
            if (f == null) false else {
                val tmp = File(f.path + ".tmp")
                tmp.writeBytes(Base64.decode(b64, Base64.DEFAULT))
                if (f.exists()) f.delete()
                tmp.renameTo(f)
            }
        } catch (e: Throwable) { false }
    }

    /** A photo as base64, or an empty text when there is no such file. */
    @JavascriptInterface
    fun progRead(name: String): String {
        return try {
            val f = progFile(name)
            if (f != null && f.isFile) Base64.encodeToString(f.readBytes(), Base64.NO_WRAP) else ""
        } catch (e: Throwable) { "" }
    }

    @JavascriptInterface
    fun progDelete(name: String): Boolean {
        return try { progFile(name)?.delete() ?: false } catch (e: Throwable) { false }
    }

    /** While the private photos are open: no screenshots, and the list of recent apps shows nothing of the screen. */
    @JavascriptInterface
    fun secure(on: Boolean) {
        act.runOnUiThread {
            try {
                if (on) act.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                else act.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            } catch (e: Throwable) { }
        }
    }

    /** A manufacturer's web page over the app, to read a product's nutrition values. */
    @JavascriptInterface
    fun openWeb(url: String, lang: String, dark: Boolean) = act.openWeb(url, lang, dark)

    @JavascriptInterface
    fun closeWeb() = act.closeWebPanel(false)

    @JavascriptInterface
    fun webMessage(text: String) = act.webMessage(text)

    private fun en() = prefs.getString("lang", "he") == "en"

    /** "he" or "en": used for notification texts and system dialogs. */
    @JavascriptInterface
    fun setLang(lang: String) {
        prefs.edit().putString("lang", lang).apply()
    }

    @JavascriptInterface
    fun appVersion(): String = try {
        act.packageManager.getPackageInfo(act.packageName, 0).versionName ?: ""
    } catch (_: Exception) { "" }

    /** kind: json | text | csv */
    @JavascriptInterface
    fun saveFile(name: String, content: String, kind: String) {
        act.runOnUiThread {
            act.pendingSave = content
            try {
                when (kind) {
                    "json" -> act.saveJson.launch(name)
                    "csv" -> act.saveCsv.launch(name)
                    else -> act.saveText.launch(name)
                }
            } catch (e: Exception) {
                act.pendingSave = null
                toast(if (en()) "Couldn't open the save dialog" else "לא הצלחתי לפתוח את חלון השמירה")
            }
        }
    }

    @JavascriptInterface
    fun shareText(text: String) {
        act.runOnUiThread {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, text)
            }
            try { act.startActivity(Intent.createChooser(send, if (en()) "Share" else "שיתוף")) } catch (_: Exception) { }
        }
    }

    @JavascriptInterface
    fun toast(msg: String) {
        act.runOnUiThread { Toast.makeText(act, msg, Toast.LENGTH_SHORT).show() }
    }

    @JavascriptInterface
    fun setBars(bg: String, dark: Boolean) = act.setBars(bg, dark)

    // ---------- reading a written note ----------
    /** mode: "ocr" (read offline) or "lens" (send to Google Lens); source: "camera" or "gallery" */
    @JavascriptInterface
    fun photo(mode: String, source: String) = act.photo(mode, source)

    /** The font size the user set on the phone (1.0 = normal), so the app's text follows it. */
    @JavascriptInterface
    fun fontScale(): Float = try { act.resources.configuration.fontScale } catch (_: Exception) { 1f }

    /** Reads the last nutrition-label photo offline (window.onLabelText). */
    @JavascriptInterface
    fun labelOcr(mode: String) = act.labelOcr(mode)

    @JavascriptInterface
    fun ocrCamera() = act.ocrCamera()

    @JavascriptInterface
    fun ocrGallery() = act.ocrGallery()

    @JavascriptInterface
    fun openLens(): Boolean {
        var ok = false
        val latch = java.util.concurrent.CountDownLatch(1)
        act.runOnUiThread { ok = act.openLens(); latch.countDown() }
        latch.await(3, java.util.concurrent.TimeUnit.SECONDS)
        return ok
    }

    @JavascriptInterface
    fun readClipboard(): String {
        var text = ""
        val latch = java.util.concurrent.CountDownLatch(1)
        act.runOnUiThread { text = act.readClipboard(); latch.countDown() }
        latch.await(3, java.util.concurrent.TimeUnit.SECONDS)
        return text
    }

    // ---------- reminders ----------
    @JavascriptInterface
    fun setReminder(enabled: Boolean, hour: Int, minute: Int) {
        prefs.edit()
            .putBoolean("rem_on", enabled)
            .putInt("rem_h", hour)
            .putInt("rem_m", minute)
            .apply()
        Reminders.schedule(act)
    }

    /** How many meals were logged on a date (yyyy-mm-dd); the reminder skips full days. */
    @JavascriptInterface
    fun setDayStatus(date: String, meals: Int) {
        prefs.edit().putString("status_date", date).putInt("status_meals", meals).apply()
    }

    // ---------- AI chat (Google Gemini) ----------
    @JavascriptInterface
    fun aiStream(id: String, model: String, key: String, body: String) = Ai.stream(act, id, model, key, body)

    @JavascriptInterface
    fun aiGet(id: String, path: String, key: String) = Ai.get(act, id, path, key)

    @JavascriptInterface
    fun aiCancel(id: String) = Ai.cancel(id)

    // ---------- water ----------
    @JavascriptInterface
    fun setWaterStatus(date: String, ml: Int, goal: Int, cup: Int) {
        prefs.edit().putString("w_date", date).putInt("w_ml", ml).putInt("w_goal", goal).putInt("w_cup", cup).apply()
    }

    @JavascriptInterface
    fun setWaterReminder(on: Boolean, wakeMin: Int, sleepMin: Int, everyMin: Int) {
        prefs.edit().putBoolean("wr_on", on).putInt("wr_wake", wakeMin).putInt("wr_sleep", sleepMin).putInt("wr_every", everyMin).apply()
        WaterReminders.schedule(act)
    }

    @JavascriptInterface
    fun takePendingWater(): String = WaterReminders.takePending(act)

    @JavascriptInterface
    fun hasNotificationPermission(): Boolean = act.hasNotifPermission()

    @JavascriptInterface
    fun requestNotificationPermission() = act.askNotifPermission()

    // ---------- gym rest timer ----------
    @JavascriptInterface
    fun restStart(seconds: Int, title: String, text: String) = RestTimer.start(act, seconds, title, text)

    @JavascriptInterface
    fun restCancel() = RestTimer.cancel(act)

    /** A short buzz (tap feedback) or a long one. */
    @JavascriptInterface
    fun vibrate(long: Boolean) = RestTimer.vibrate(act, long)

    // ---------- automatic backup to the app's private storage ----------
    @JavascriptInterface
    fun autoBackup(json: String) {
        Thread {
            synchronized(backupLock) { // one write at a time: two quick saves must not mix their files
                try {
                    val dir = act.filesDir
                    val tmp = File(dir, "backup.tmp")
                    tmp.writeText(json, Charsets.UTF_8)
                    val main = File(dir, "backup.json")
                    if (main.exists() && looksWhole(main)) main.copyTo(File(dir, "backup.prev.json"), overwrite = true)
                    tmp.renameTo(main)
                } catch (_: Exception) { }
            }
        }.start()
    }

    @JavascriptInterface
    fun readAutoBackup(): String {
        return synchronized(backupLock) {
            try {
                // the last backup; if it was cut in the middle (the phone died while writing), the one before it
                val f = listOf("backup.json", "backup.prev.json").map { File(act.filesDir, it) }.firstOrNull { it.exists() && looksWhole(it) }
                f?.readText(Charsets.UTF_8) ?: ""
            } catch (_: Exception) { "" }
        }
    }
}
