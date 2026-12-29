package ai.omnilocal.phone

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.onCompletion
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Bridge nativo Google AI Edge LiteRT-LM (.litertlm) per inferenza 100% on-device su Android
 * (es. MedGemma 2 E4B ~4.7 GB su Galaxy S25 Ultra).
 *
 * I modelli selezionati tramite SAF vengono copiati in `filesDir/local_models/` in modo sicuro
 * senza richiedere `MANAGE_EXTERNAL_STORAGE`.
 */
object LocalLlmBridge {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Any()

    @Volatile
    private var engine: Engine? = null
    @Volatile
    private var conversation: Conversation? = null
    @Volatile
    private var loadedModelName: String = ""
    @Volatile
    private var loadedBackend: String = ""
    @Volatile
    private var activeJob: Job? = null
    @Volatile
    private var isLoading: Boolean = false
    @Volatile
    private var lastError: String = ""

    interface EventEmitter {
        fun emit(eventName: String, jsonDetail: String)
    }

    private fun modelsDir(context: Context): File {
        val d = File(context.filesDir, "local_models")
        if (!d.exists()) d.mkdirs()
        return d
    }

    private fun sanitizeFileName(raw: String): String {
        val clean = raw.replace(Regex("[^A-Za-z0-9._-]"), "_").trim('_', '.')
        if (clean.isEmpty()) return "model.litertlm"
        return if (clean.lowercase().endsWith(".litertlm") || clean.lowercase().endsWith(".task")) {
            clean
        } else {
            "$clean.litertlm"
        }
    }

    private fun queryDisplayName(context: Context, uri: Uri): String {
        return try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val n = c.getString(idx)
                        if (!n.isNullOrBlank()) return n.trim()
                    }
                }
            }
            uri.lastPathSegment?.substringAfterLast('/') ?: "model.litertlm"
        } catch (_: Exception) {
            "model.litertlm"
        }
    }

    private fun queryFileSize(context: Context, uri: Uri): Long {
        return try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val idx = c.getColumnIndex(OpenableColumns.SIZE)
                    if (idx >= 0 && !c.isNull(idx)) return c.getLong(idx)
                }
            }
            -1L
        } catch (_: Exception) {
            -1L
        }
    }

    @JvmStatic
    fun getStatusJson(): String {
        val out = JSONObject()
        out.put("available", true)
        out.put("loaded", engine != null)
        out.put("loading", isLoading)
        out.put("busy", activeJob?.isActive == true)
        out.put("modelName", loadedModelName)
        out.put("backend", loadedBackend)
        if (lastError.isNotEmpty()) out.put("error", lastError)
        return out.toString()
    }

    @JvmStatic
    fun listModelsJson(context: Context): String {
        val arr = JSONArray()
        val files = modelsDir(context).listFiles() ?: emptyArray()
        files
            .filter { it.isFile && (it.name.lowercase().endsWith(".litertlm") || it.name.lowercase().endsWith(".task")) }
            .sortedByDescending { it.lastModified() }
            .forEach { f ->
                val obj = JSONObject()
                obj.put("name", f.name)
                obj.put("sizeBytes", f.length())
                obj.put("sizeGb", Math.round((f.length() / (1024.0 * 1024.0 * 1024.0)) * 100.0) / 100.0)
                obj.put("loaded", f.name == loadedModelName && engine != null)
                arr.put(obj)
            }
        return arr.toString()
    }

    @JvmStatic
    fun deleteModel(context: Context, fileName: String): Boolean {
        val safe = File(fileName).name
        if (safe.isEmpty() || safe != fileName) return false
        val target = File(modelsDir(context), safe)
        if (safe == loadedModelName) {
            unloadModel()
        }
        return target.exists() && target.delete()
    }

    @JvmStatic
    fun importModelFromUri(context: Context, uri: Uri, emitter: EventEmitter) {
        scope.launch {
            val rawName = queryDisplayName(context, uri)
            val safeName = sanitizeFileName(rawName)
            val totalBytes = queryFileSize(context, uri)
            val destFile = File(modelsDir(context), safeName)
            val tmpFile = File(modelsDir(context), "$safeName.part")
            try {
                context.contentResolver.openInputStream(uri)?.use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        val buf = ByteArray(1024 * 1024) // 1 MB buffer per import rapidi di file da 4-5 GB
                        var copied = 0L
                        var lastPct = -1
                        while (true) {
                            val read = input.read(buf)
                            if (read <= 0) break
                            output.write(buf, 0, read)
                            copied += read
                            if (totalBytes > 0) {
                                val pct = ((copied * 100) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct != lastPct && (pct % 2 == 0 || pct == 100)) {
                                    lastPct = pct
                                    val ev = JSONObject()
                                    ev.put("name", safeName)
                                    ev.put("copiedBytes", copied)
                                    ev.put("totalBytes", totalBytes)
                                    ev.put("pct", pct)
                                    ev.put("done", false)
                                    emitter.emit("omnilocal:local-llm-import", ev.toString())
                                }
                            }
                        }
                        output.flush()
                    }
                } ?: throw IllegalStateException("Impossibile leggere il file selezionato.")

                if (destFile.exists()) destFile.delete()
                if (!tmpFile.renameTo(destFile)) {
                    throw IllegalStateException("Impossibile finalizzare il file modello.")
                }

                val doneEv = JSONObject()
                doneEv.put("name", safeName)
                doneEv.put("sizeBytes", destFile.length())
                doneEv.put("pct", 100)
                doneEv.put("done", true)
                emitter.emit("omnilocal:local-llm-import", doneEv.toString())
            } catch (e: Exception) {
                tmpFile.delete()
                val errEv = JSONObject()
                errEv.put("name", safeName)
                errEv.put("done", false)
                errEv.put("error", e.message ?: "Errore importazione modello.")
                emitter.emit("omnilocal:local-llm-import", errEv.toString())
            }
        }
    }

    @JvmStatic
    fun loadModel(context: Context, fileName: String, preferredBackend: String, emitter: EventEmitter) {
        val safe = File(fileName).name
        val target = File(modelsDir(context), safe)
        if (!target.isFile) {
            lastError = "Modello non trovato: $safe"
            emitter.emit("omnilocal:local-llm-status", getStatusJson())
            return
        }
        if (isLoading) return
        scope.launch {
            isLoading = true
            lastError = ""
            emitter.emit("omnilocal:local-llm-status", getStatusJson())
            try {
                unloadInternal()
                val wantGpu = preferredBackend.equals("gpu", ignoreCase = true)
                val tryOrder = if (wantGpu) listOf("GPU", "CPU") else listOf("CPU", "GPU")
                var initErr: Exception? = null
                var created: Engine? = null
                var usedBackend = ""

                for (bk in tryOrder) {
                    try {
                        val bObj: Backend = if (bk == "GPU") Backend.GPU() else Backend.CPU()
                        val cfg = EngineConfig(
                            modelPath = target.absolutePath,
                            backend = bObj,
                        )
                        val e = Engine(cfg)
                        e.initialize()
                        created = e
                        usedBackend = bk
                        break
                    } catch (ex: Exception) {
                        initErr = ex
                    }
                }

                if (created == null) {
                    throw initErr ?: IllegalStateException("Inizializzazione LiteRT-LM fallita.")
                }

                synchronized(lock) {
                    engine = created
                    conversation = null
                    loadedModelName = safe
                    loadedBackend = usedBackend
                }
                lastError = ""
            } catch (e: Exception) {
                lastError = e.message ?: "Errore caricamento LiteRT-LM."
            } finally {
                isLoading = false
                emitter.emit("omnilocal:local-llm-status", getStatusJson())
            }
        }
    }

    private fun unloadInternal() {
        activeJob?.cancel()
        activeJob = null
        synchronized(lock) {
            try {
                conversation?.close()
            } catch (_: Exception) {
            }
            conversation = null
            try {
                engine?.close()
            } catch (_: Exception) {
            }
            engine = null
            loadedModelName = ""
            loadedBackend = ""
        }
    }

    @JvmStatic
    fun unloadModel() {
        unloadInternal()
    }

    @JvmStatic
    fun stopGeneration() {
        activeJob?.cancel()
        activeJob = null
    }

    @JvmStatic
    fun sendMessage(
        prompt: String,
        systemPrompt: String?,
        resetConversation: Boolean,
        emitter: EventEmitter,
    ) {
        val currentEngine = engine
        if (currentEngine == null) {
            val err = JSONObject()
            err.put("error", "Nessun modello on-device caricato. Seleziona prima un file .litertlm.")
            emitter.emit("omnilocal:local-llm-error", err.toString())
            return
        }

        activeJob?.cancel()
        activeJob = scope.launch {
            try {
                val conv = synchronized(lock) {
                    if (resetConversation || conversation == null) {
                        try {
                            conversation?.close()
                        } catch (_: Exception) {
                        }
                        conversation = currentEngine.createConversation()
                    }
                    conversation!!
                }

                val fullPrompt = if (!systemPrompt.isNullOrBlank() && resetConversation) {
                    "[ISTRUZIONI DI SISTEMA]\n$systemPrompt\n\n[UTENTE]\n$prompt"
                } else {
                    prompt
                }

                val startMs = System.currentTimeMillis()
                var totalChars = 0
                conv.sendMessageAsync(fullPrompt)
                    .catch { throwable ->
                        if (throwable !is CancellationException) {
                            val err = JSONObject()
                            err.put("error", throwable.message ?: "Errore generazione on-device.")
                            emitter.emit("omnilocal:local-llm-error", err.toString())
                        }
                    }
                    .onCompletion { cause ->
                        if (cause == null || cause is CancellationException) {
                            val done = JSONObject()
                            done.put("elapsedMs", System.currentTimeMillis() - startMs)
                            done.put("chars", totalChars)
                            done.put("cancelled", cause is CancellationException)
                            done.put("modelName", loadedModelName)
                            done.put("backend", loadedBackend)
                            emitter.emit("omnilocal:local-llm-done", done.toString())
                        }
                    }
                    .collect { chunk ->
                        val text = chunk.toString()
                        totalChars += text.length
                        val ev = JSONObject()
                        ev.put("delta", text)
                        emitter.emit("omnilocal:local-llm-chunk", ev.toString())
                    }
            } catch (ce: CancellationException) {
                // Gestito da onCompletion
            } catch (e: Exception) {
                val err = JSONObject()
                err.put("error", e.message ?: "Errore generazione on-device.")
                emitter.emit("omnilocal:local-llm-error", err.toString())
            } finally {
                activeJob = null
            }
        }
    }
}
