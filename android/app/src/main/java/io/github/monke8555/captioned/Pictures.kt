package io.github.monke8555.captioned

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Movie
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.util.Log
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.sqrt

private const val KEEP = 60
private const val FRAMES = 16
private const val FRAMES_SIZE = 8_000_000 // bytes; Android refuses a widget with much more than this

/** Still pictures to show one after another, each for [interval] milliseconds. */
class Frames(val pictures: List<Bitmap>, val interval: Int)

/** Pictures come from Wikipedia. The latest ones are kept, so they show at once and also offline. */
object Pictures {
    private val network = Executors.newCachedThreadPool()

    private fun file(context: Context, c: Caption) =
        File(File(context.cacheDir, "pictures").apply { mkdirs() }, "${c.id}-${c.imageLink.hashCode()}")

    fun cached(context: Context, c: Caption): Bitmap? =
        file(context, c).takeIf { it.exists() }?.let { BitmapFactory.decodeFile(it.path) }

    /** Downloads the picture unless it is here already, for at most [limit] seconds. Not for the main thread. */
    fun load(context: Context, c: Caption, limit: Long = 20): Bitmap? = cached(context, c) ?: runCatching {
        // Without a connection even finding Wikipedia's address can take minutes, so limit all of it together.
        val download = network.submit(Callable { connect(c.imageLink).inputStream.use { it.readBytes() } })
        val bytes = try { download.get(limit, TimeUnit.SECONDS) } finally { download.cancel(true) }
        val picture = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        if (picture != null) {
            file(context, c).writeBytes(bytes)
            file(context, c).parentFile?.listFiles()?.sortedByDescending { it.lastModified() }?.drop(KEEP)?.forEach { it.delete() }
        }
        picture
    }.onFailure { Log.w("Captioned", "No picture for ${c.id}: $it") }.getOrNull()

    /** The same picture for the app itself, where a GIF plays as it is. */
    fun loadMoving(context: Context, c: Caption): Drawable? {
        val still = load(context, c) ?: return null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            runCatching { return ImageDecoder.decodeDrawable(ImageDecoder.createSource(file(context, c))) }
        }
        return BitmapDrawable(context.resources, still)
    }

    /** A widget can't play a GIF, so it flips through some of its frames. Null when nothing moves. */
    @Suppress("DEPRECATION") // Movie is the only part of Android that can show a GIF at a chosen moment
    fun frames(context: Context, c: Caption): Frames? = runCatching {
        if (!c.imageLink.contains(".gif", ignoreCase = true)) return null
        val bytes = withDelays(file(context, c).readBytes())
        val movie = Movie.decodeByteArray(bytes, 0, bytes.size) ?: return null
        val scale = minOf(1f, sqrt(FRAMES_SIZE / (4f * FRAMES * movie.width() * movie.height())))
        val pictures = List(FRAMES) { i ->
            val picture = Bitmap.createBitmap((movie.width() * scale).toInt(), (movie.height() * scale).toInt(), Bitmap.Config.ARGB_8888)
            movie.setTime(movie.duration() * i / FRAMES)
            Canvas(picture).apply { scale(scale, scale) }.let { movie.draw(it, 0f, 0f) }
            picture
        }
        if (pictures.all { it.sameAs(pictures[0]) }) null else Frames(pictures, maxOf(80, movie.duration() / FRAMES))
    }.getOrNull()
}

/** Some GIFs give their frames no time at all. Browsers show each for a tenth of a second then, so do the same. */
fun withDelays(gif: ByteArray): ByteArray {
    for (i in 0 until gif.size - 7) {
        val timed = gif[i] == 0x21.toByte() && gif[i + 1] == 0xF9.toByte() && gif[i + 2] == 4.toByte() && gif[i + 7] == 0.toByte()
        if (timed && gif[i + 4] == 0.toByte() && gif[i + 5] == 0.toByte()) gif[i + 4] = 10 // hundredths of a second
    }
    return gif
}
