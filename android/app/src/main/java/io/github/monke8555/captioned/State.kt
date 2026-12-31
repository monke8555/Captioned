package io.github.monke8555.captioned

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.util.UUID

private const val SERVER = "https://captioned.omerhijazi.workers.dev"
private const val BATCH = 40 // the most the server takes at once
private const val SYNC_EVERY = 6 * 60 * 60 * 1000L

class Caption(val json: JSONObject) {
    val id: String = json.getString("id")
    val caption: String = json.getString("caption")
    val article: String = json.getString("article")
    val articleLink: String = json.getString("article_link")
    val imageLink: String = json.getString("image_link")
}

fun connect(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
    connectTimeout = 6000
    readTimeout = 8000
    setRequestProperty("User-Agent", "Captioned (Android)")
}

/** Everything the app remembers, shared by the widget and the app itself. */
class State private constructor(context: Context) {
    private val prefs = context.getSharedPreferences("captioned", Context.MODE_PRIVATE)
    private val listFile = File(context.filesDir, "captions.json")
    private val kept = JSONObject(prefs.getString("state", "{}")!!)

    private var version = -1
    private var captions = mapOf<String, Caption>()
    private var deck: Deck
    private val saved = kept.list("saved") { getJSONObject(it) }.map(::Caption).toMutableList() // newest first
    private val votes = kept.optJSONObject("votes") ?: JSONObject()
    private val waiting = kept.list("waiting") { getString(it) }.toMutableSet()
    private val device = kept.optString("device").ifEmpty { UUID.randomUUID().toString() }
    private var synced = 0L

    init {
        val newest = runCatching { JSONObject(listFile.readText()) }.getOrNull()
        if (newest == null || !use(newest)) {
            val csv = context.assets.open("captions.csv").bufferedReader().use { it.readText() }
            captions = parseCsv(csv).map { Caption(JSONObject(it)) }.associateBy { it.id }
        }
        deck = Deck(captions.keys, kept.list("history") { getString(it) }, kept.optInt("at", -1), kept.optInt("far", -1), kept.optString("day"))
    }

    private fun use(list: JSONObject): Boolean {
        val all = list.list("captions") { getJSONObject(it) }.map(::Caption).associateBy { it.id }
        if (all.isEmpty()) return false
        version = list.getInt("version")
        captions = all
        return true
    }

    val current @Synchronized get() = captions.getValue(deck.current)
    val upcoming @Synchronized get() = captions.getValue(deck.peek()).also { keep() }
    val canGoBack @Synchronized get() = deck.canGoBack
    val isBehind @Synchronized get() = deck.isBehind
    val savedList @Synchronized get() = saved.toList()

    @Synchronized fun isSaved(id: String) = saved.any { it.id == id }
    @Synchronized fun voteOf(id: String) = votes.optInt(id)

    @Synchronized fun next() { deck.next(); keep() }
    @Synchronized fun back() { deck.back(); keep() }
    @Synchronized fun continueHere() { deck.continueHere(); keep() }
    @Synchronized fun newDay() = deck.newDay(LocalDate.now().toString()).also { keep() }

    /** Pressing the same thumb again takes the vote back. */
    @Synchronized fun vote(id: String, vote: Int) {
        if (voteOf(id) == vote) votes.remove(id) else votes.put(id, vote)
        waiting += id
        keep()
    }

    @Synchronized fun toggleSaved(id: String, caption: Caption? = captions[id]) {
        if (!saved.removeAll { it.id == id } && caption != null) saved.add(0, caption)
        waiting += id
        keep()
    }

    private fun keep() {
        kept.put("history", JSONArray(deck.history)).put("at", deck.at).put("far", deck.far).put("day", deck.day)
            .put("saved", JSONArray(saved.map { it.json })).put("votes", votes)
            .put("waiting", JSONArray(waiting)).put("device", device)
        prefs.edit().putString("state", kept.toString()).apply()
    }

    /** Sends what is waiting and picks up changes to the captions. Not for the main thread. */
    fun sync() {
        runCatching { send() } // offline: it is sent later
        if (System.currentTimeMillis() - synced < SYNC_EVERY) return
        runCatching {
            val c = connect("$SERVER/captions?have=$version")
            when (c.responseCode) {
                204 -> {}
                200 -> {
                    val text = c.inputStream.bufferedReader().use { it.readText() }
                    replaceList(text)
                }
                else -> return
            }
            synced = System.currentTimeMillis()
        }
    }

    /** The place and the day stay as they are. */
    @Synchronized private fun replaceList(text: String) {
        if (!use(JSONObject(text))) return
        val fresh = File(listFile.path + ".new")
        fresh.writeText(text)
        fresh.renameTo(listFile)
        deck = Deck(captions.keys, deck.history, deck.at, deck.far, deck.day)
        keep()
    }

    @Synchronized private fun reaction(id: String) =
        JSONObject().put("id", id).put("vote", voteOf(id)).put("saved", isSaved(id))

    private fun send() {
        while (true) {
            val sent = synchronized(this) { waiting.take(BATCH).associateWith { reaction(it).toString() } }
            if (sent.isEmpty()) return
            val c = connect("$SERVER/reactions")
            c.requestMethod = "POST"
            c.doOutput = true
            c.outputStream.use { it.write("""{"device":"$device","reactions":[${sent.values.joinToString(",")}]}""".toByteArray()) }
            // 400 would be refused every time, so let it go.
            if (c.responseCode != 200 && c.responseCode != 400) return
            synchronized(this) {
                // Anything changed again while this was on its way still has to be sent.
                waiting.removeAll { sent[it] == reaction(it).toString() }
                keep()
            }
        }
    }

    companion object {
        private var state: State? = null
        @Synchronized fun get(context: Context) = state ?: State(context.applicationContext).also { state = it }
    }
}

private fun <T> JSONObject.list(name: String, item: JSONArray.(Int) -> T): List<T> =
    optJSONArray(name)?.let { a -> List(a.length()) { a.item(it) } } ?: emptyList()
