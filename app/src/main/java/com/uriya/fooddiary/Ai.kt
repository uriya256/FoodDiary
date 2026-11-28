package com.uriya.fooddiary

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/** Talks to Google Gemini for the in-app chat. Runs on background threads and streams the answer to the page. */
object Ai {
    private const val BASE = "https://generativelanguage.googleapis.com/v1beta/"
    private val running = ConcurrentHashMap<String, HttpURLConnection>()
    /** Requests the page stopped: not tried again, and their errors are not reported. */
    private val cancelled: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private val SAFE_MODEL = Regex("^[A-Za-z0-9._-]{3,80}$")
    private val SAFE_PATH = Regex("^models(\\?[A-Za-z0-9=&_-]*)?$")

    private fun q(s: String) = JSONObject.quote(s)

    private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8")

    /**
     * Whether the phone has a network that reaches the internet right now. Any of its networks counts: right after
     * the camera (or while the app was in the background) the phone may hold this app's network back for a moment,
     * and then the app's own network looks missing although the phone is online.
     */
    @Suppress("DEPRECATION")
    private fun online(act: MainActivity): Boolean = try {
        val cm = act.getSystemService(ConnectivityManager::class.java)
        if (cm == null) true
        else (listOfNotNull(cm.activeNetwork) + cm.allNetworks.toList()).any {
            cm.getNetworkCapabilities(it)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        }
    } catch (_: Exception) { true }

    /** Error codes for failures without an HTTP answer: 0 no internet, -1 the connection dropped, -2 Google didn't answer in time. */
    private fun failCode(act: MainActivity, e: Exception) = when {
        e is SocketTimeoutException -> -2
        !online(act) -> 0
        else -> -1
    }

    fun stream(act: MainActivity, id: String, model: String, key: String, body: String) {
        if (!SAFE_MODEL.matches(model)) { act.js("window.onAiError && window.onAiError(${q(id)}, 404, 'bad model')"); return }
        Thread {
            val bytes = body.toByteArray(Charsets.UTF_8)
            var netTries = 0
            while (true) {
                var conn: HttpURLConnection? = null
                var answered = false // Google sent a status: from here on nothing is sent again
                var again = false
                try {
                    // The key goes in the x-goog-api-key header; if Google refuses that, try once with ?key= (works for both "AQ." and "AIza" keys)
                    for (attempt in 0..1) {
                        val viaQuery = attempt == 1
                        conn = (URL("${BASE}models/$model:streamGenerateContent?alt=sse" + (if (viaQuery) "&key=" + enc(key) else "")).openConnection() as HttpURLConnection).apply {
                            requestMethod = "POST"
                            doOutput = true
                            connectTimeout = 20000
                            readTimeout = 90000
                            setFixedLengthStreamingMode(bytes.size) // a photo is a big body: sent as it is, not copied first
                            setRequestProperty("Content-Type", "application/json; charset=utf-8")
                            if (!viaQuery) setRequestProperty("x-goog-api-key", key)
                        }
                        if (id in cancelled) { cancelled.remove(id); return@Thread }
                        running[id] = conn!!
                        conn!!.outputStream.use { it.write(bytes) }
                        val code = conn!!.responseCode
                        answered = true
                        if (code !in 200..299) {
                            val err = try { conn!!.errorStream?.bufferedReader(Charsets.UTF_8)?.readText() ?: "" } catch (_: Exception) { "" }
                            if (!viaQuery && (code == 401 || code == 403) && id !in cancelled) { conn!!.disconnect(); answered = false; continue }
                            if (id !in cancelled) act.js("window.onAiError && window.onAiError(${q(id)}, $code, ${q(err.take(2000))})")
                        } else {
                            conn!!.inputStream.bufferedReader(Charsets.UTF_8).use { r ->
                                while (true) {
                                    val line = r.readLine() ?: break
                                    if (line.startsWith("data:")) act.js("window.onAiChunk && window.onAiChunk(${q(id)}, ${q(line.substring(5).trim())})")
                                }
                            }
                            if (id !in cancelled) act.js("window.onAiDone && window.onAiDone(${q(id)})")
                        }
                        break
                    }
                } catch (e: Exception) {
                    if (id !in cancelled) {
                        // It failed before Google answered (no network for a moment, the app just came back from the camera): once more, a bit later.
                        if (!answered && netTries == 0 && e !is SocketTimeoutException) { netTries++; again = true }
                        else act.js("window.onAiError && window.onAiError(${q(id)}, ${failCode(act, e)}, ${q(e.toString())})")
                    }
                } finally {
                    running.remove(id)
                    conn?.disconnect()
                }
                if (again && id !in cancelled) {
                    try { Thread.sleep(1500) } catch (_: InterruptedException) { }
                    continue
                }
                break
            }
            cancelled.remove(id)
        }.start()
    }

    fun get(act: MainActivity, id: String, path: String, key: String) {
        if (!SAFE_PATH.matches(path)) { act.js("window.onAiHttp && window.onAiHttp(${q(id)}, 400, '')"); return }
        Thread {
            var code = 0
            var text = ""
            try {
                for (attempt in 0..1) {
                    val viaQuery = attempt == 1
                    val url = BASE + path + (if (viaQuery) (if (path.contains("?")) "&" else "?") + "key=" + enc(key) else "")
                    val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 20000
                        readTimeout = 30000
                        if (!viaQuery) setRequestProperty("x-goog-api-key", key)
                    }
                    try {
                        code = conn.responseCode
                        text = try {
                            (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                        } catch (_: Exception) { "" }
                    } finally { conn.disconnect() }
                    if (viaQuery || (code != 401 && code != 403)) break
                }
                act.js("window.onAiHttp && window.onAiHttp(${q(id)}, $code, ${q(text)})")
            } catch (e: Exception) {
                act.js("window.onAiHttp && window.onAiHttp(${q(id)}, ${failCode(act, e)}, ${q(e.toString())})")
            }
        }.start()
    }

    fun cancel(id: String) {
        cancelled.add(id)
        running.remove(id)?.let { c -> Thread { try { c.disconnect() } catch (_: Exception) { } }.start() }
    }
}
