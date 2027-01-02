package ai.omnilocal.phone

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Periodic background worker (every 15 min) that fetches new scheduled agent runs
 * and due Morning Briefings from the configured Omniko server and displays native
 * high-importance Android notifications even when the app / WebView is closed.
 */
class NotificationPollWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_ENABLED, true)) return Result.success()
        val serverUrl = (prefs.getString(KEY_SERVER_URL, "") ?: "").trim().trimEnd('/')
        val apiToken = (prefs.getString(KEY_API_TOKEN, "") ?: "").trim()
        if (serverUrl.isEmpty()) return Result.success()

        ensureChannel(applicationContext)

        if (!canPostNotifications(applicationContext)) {
            return Result.success()
        }

        try {
            pollAgentRuns(applicationContext, prefs, serverUrl, apiToken)
        } catch (_: Exception) {
            // keep going so wake-check can still run
        }

        try {
            pollMorningBriefing(applicationContext, prefs, serverUrl, apiToken)
        } catch (_: Exception) {
            // silent retry on next WorkManager window
        }

        return Result.success()
    }

    private fun pollAgentRuns(
        context: Context,
        prefs: android.content.SharedPreferences,
        serverUrl: String,
        apiToken: String,
    ) {
        val lang = prefs.getString(KEY_LANG, "en") ?: "en"
        val feedResp = httpRequest("$serverUrl/api/notifications/feed?lang=$lang", "GET", apiToken, null)
        if (feedResp != null) {
            val json = JSONObject(feedResp)
            val items = json.optJSONArray("items") ?: return
            handleUnifiedItems(context, prefs, items)
            return
        }
        // Fallback for older servers without /api/notifications/feed
        val resp = httpRequest("$serverUrl/api/agents/notifications", "GET", apiToken, null) ?: return
        val json = JSONObject(resp)
        val runs = json.optJSONArray("recent_runs") ?: return
        val converted = JSONArray()
        for (i in 0 until runs.length()) {
            val r = runs.optJSONObject(i) ?: continue
            val id = r.optString("id", "").trim()
            if (id.isEmpty()) continue
            val agentName = r.optString("agent_name", "Omniko")
            val status = r.optString("status", "ok")
            val preview = r.optString("preview", "").ifBlank {
                "Open Omniko to read the latest agent report."
            }
            converted.put(
                JSONObject()
                    .put("id", "agent:$id")
                    .put("title", if (status == "ok") "$agentName · Report ready" else "$agentName · Execution error")
                    .put("body", preview)
            )
        }
        handleUnifiedItems(context, prefs, converted)
    }

    private fun handleUnifiedItems(
        context: Context,
        prefs: android.content.SharedPreferences,
        items: JSONArray,
    ) {
        val seenRaw = prefs.getString(KEY_SEEN_RUNS, null)
        val seen = linkedSetOf<String>()
        if (seenRaw != null) {
            try {
                val arr = JSONArray(seenRaw)
                for (i in 0 until arr.length()) {
                    seen.add(arr.optString(i))
                }
            } catch (_: Exception) {
            }
        }

        // First run: seed historical items to avoid spamming old alerts.
        if (seenRaw == null) {
            for (i in 0 until items.length()) {
                val id = items.optJSONObject(i)?.optString("id") ?: ""
                if (id.isNotEmpty()) seen.add(id)
            }
            saveSeenRuns(prefs, seen)
            return
        }

        var changed = false
        for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            val id = item.optString("id", "").trim()
            if (id.isEmpty() || seen.contains(id)) continue
            seen.add(id)
            changed = true
            val title = item.optString("title", "Omniko")
            val body = item.optString("body", "").ifBlank { "Open Omniko for details." }
            showNotification(context, id.hashCode(), title, body)
        }

        if (changed) {
            saveSeenRuns(prefs, seen)
        }
    }

    private fun pollMorningBriefing(
        context: Context,
        prefs: android.content.SharedPreferences,
        serverUrl: String,
        apiToken: String,
    ) {
        val lang = prefs.getString(KEY_LANG, "en") ?: "en"
        val body = JSONObject().put("lang", lang).toString()
        val resp = httpRequest("$serverUrl/api/briefing/wake-check", "POST", apiToken, body) ?: return
        val json = JSONObject(resp)
        if (!json.optBoolean("due", false)) return
        val briefing = json.optJSONObject("briefing") ?: return
        val briefingId = briefing.optString("id", "").ifBlank { briefing.optString("date", "") }
        if (briefingId.isEmpty()) return

        val lastBriefingId = prefs.getString(KEY_LAST_BRIEFING_ID, "") ?: ""
        if (briefingId == lastBriefingId) return

        val script = briefing.optString("spoken_script", "")
            .ifBlank { briefing.optString("text_md", "") }
            .replace(Regex("\\s+"), " ")
            .trim()
            .take(180)
        val title = if (lang == "it") "Morning Briefing pronto" else "Morning Briefing ready"
        val text = script.ifBlank {
            if (lang == "it") "Il tuo riepilogo mattutino è pronto." else "Your personalized morning briefing is ready."
        }
        showNotification(context, ("briefing:$briefingId").hashCode(), title, text)
        prefs.edit().putString(KEY_LAST_BRIEFING_ID, briefingId).apply()
    }

    private fun saveSeenRuns(prefs: android.content.SharedPreferences, seen: LinkedHashSet<String>) {
        val trimmed = seen.toList().takeLast(120)
        val arr = JSONArray()
        for (id in trimmed) arr.put(id)
        prefs.edit().putString(KEY_SEEN_RUNS, arr.toString()).apply()
    }

    private fun httpRequest(urlStr: String, method: String, apiToken: String, body: String?): String? {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 8000
            readTimeout = 15000
            setRequestProperty("Accept", "application/json")
            if (apiToken.isNotEmpty()) {
                setRequestProperty("Authorization", "Bearer $apiToken")
            }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        return try {
            if (body != null) {
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body) }
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                null
            } else {
                BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun showNotification(context: Context, rawId: Int, title: String, body: String) {
        if (!canPostNotifications(context)) return
        val notifId = (rawId and 0x7FFFFFFF).coerceAtLeast(1)
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        val contentIntent = launchIntent?.let {
            PendingIntent.getActivity(context, notifId, it, piFlags)
        }

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_omnilocal)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
        if (contentIntent != null) {
            builder.setContentIntent(contentIntent)
        }
        NotificationManagerCompat.from(context).notify(notifId, builder.build())
    }

    companion object {
        const val CHANNEL_ID = "omniko_alerts"
        private const val CHANNEL_NAME = "Omniko Alerts"
        private const val CHANNEL_DESC = "Agent reports, Morning Briefings, reminders, and completed tasks."
        private const val PREFS_NAME = "omnilocal_bg_notifications"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_API_TOKEN = "api_token"
        private const val KEY_ENABLED = "enabled"
        private const val KEY_LANG = "lang"
        private const val KEY_SEEN_RUNS = "seen_run_ids"
        private const val KEY_LAST_BRIEFING_ID = "last_briefing_id"
        private const val WORK_NAME = "omniko_notification_poll"

        @JvmStatic
        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val existing = nm.getNotificationChannel(CHANNEL_ID)
                if (existing == null) {
                    val ch = NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH).apply {
                        description = CHANNEL_DESC
                        enableVibration(true)
                        enableLights(true)
                        lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
                    }
                    nm.createNotificationChannel(ch)
                }
            }
        }

        private fun canPostNotifications(context: Context): Boolean {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    return false
                }
            }
            return NotificationManagerCompat.from(context).areNotificationsEnabled()
        }

        @JvmStatic
        fun configure(
            context: Context,
            serverUrl: String?,
            apiToken: String?,
            enabled: Boolean,
            lang: String?,
        ) {
            ensureChannel(context)
            val cleanUrl = (serverUrl ?: "").trim().trimEnd('/')
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString(KEY_SERVER_URL, cleanUrl)
                .putString(KEY_API_TOKEN, (apiToken ?: "").trim())
                .putBoolean(KEY_ENABLED, enabled && cleanUrl.isNotEmpty())
                .putString(KEY_LANG, if ((lang ?: "en").startsWith("it")) "it" else "en")
                .apply()

            val wm = WorkManager.getInstance(context)
            if (!enabled || cleanUrl.isEmpty()) {
                wm.cancelUniqueWork(WORK_NAME)
                return
            }
            val req = PeriodicWorkRequestBuilder<NotificationPollWorker>(15, TimeUnit.MINUTES)
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build(),
                )
                .build()
            wm.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req)
        }
    }
}
