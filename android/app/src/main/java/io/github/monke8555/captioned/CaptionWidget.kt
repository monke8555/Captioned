package io.github.monke8555.captioned

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.RemoteViews
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

private const val NEXT = "next"
private const val BACK = "back"
private const val LIKE = "like"
private const val DISLIKE = "dislike"
private const val SAVE = "save"
private const val REFRESH = "refresh"
private const val RETRIES = 5

class CaptionWidget : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action == AppWidgetManager.ACTION_APPWIDGET_DELETED || action == AppWidgetManager.ACTION_APPWIDGET_DISABLED) return
        val id = intent.getStringExtra("id")
        val result = goAsync()
        val isOver = AtomicBoolean()
        val finish = { if (!isOver.getAndSet(true)) result.finish() }
        Handler(Looper.getMainLooper()).postDelayed(finish, 8000) // after 10 seconds Android would stop the app
        run(context.applicationContext, finish) { state ->
            when (action) {
                // The buttons act on the caption they were drawn with.
                LIKE -> state.vote(id!!, 1)
                DISLIKE -> state.vote(id!!, -1)
                SAVE -> state.toggleSaved(id!!)
                BACK -> state.back()
                NEXT -> if (!state.newDay()) state.next()
                else -> state.newDay()
            }
        }
    }

    companion object {
        private val worker = Executors.newSingleThreadExecutor()
        private val queued = AtomicInteger()

        /** Redraws the widgets after a change made in the app. */
        fun refresh(context: Context) = run(context.applicationContext, {}) {}

        /** Tries again for a picture that didn't load. */
        fun retry(context: Context, done: (loaded: Boolean) -> Unit) {
            val app = context.applicationContext
            run(app, { done(Pictures.cached(app, State.get(app).current) != null) }, isRetry = true) {}
        }

        fun exists(context: Context) =
            AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, CaptionWidget::class.java)).isNotEmpty()

        private fun run(context: Context, done: () -> Unit, isRetry: Boolean = false, change: (State) -> Unit) {
            queued.incrementAndGet()
            worker.execute {
                val isLast = { queued.get() == 1 }
                val limit = if (isRetry) 20L else 6L // a job has the time that a tap doesn't
                try {
                    val state = State.get(context)
                    change(state)
                    if (exists(context)) {
                        val shown = state.current
                        val cached = Pictures.cached(context, shown)
                        draw(context, state, cached, failed = false)
                        // When someone taps through quickly, only the last picture is worth loading.
                        if (cached == null && isLast()) {
                            var picture = Pictures.load(context, shown, limit)
                            // Android can take a few seconds to let a job onto the internet.
                            for (i in 1..RETRIES) {
                                if (picture != null || !isRetry || !isLast()) break
                                Thread.sleep(2000)
                                picture = Pictures.load(context, shown, limit)
                            }
                            draw(context, state, picture, failed = picture == null)
                        }
                        wakeAtMidnight(context)
                    }
                    if (isLast() && exists(context) && Pictures.cached(context, state.current) == null) {
                        // There is no connection, so nothing else would work either.
                        if (!isRetry) PictureJob.schedule(context)
                    } else if (isLast()) {
                        val before = state.current
                        state.sync()
                        if (state.current !== before && exists(context)) {
                            val picture = Pictures.load(context, state.current)
                            draw(context, state, picture, failed = picture == null)
                        }
                        val next = Pictures.load(context, state.upcoming, limit) // so Next is instant
                        if (next == null && !isRetry && exists(context)) PictureJob.schedule(context)
                        Updater.check(context)
                    }
                } finally {
                    queued.decrementAndGet()
                    done()
                }
            }
        }

        private fun draw(context: Context, state: State, picture: Bitmap?, failed: Boolean) {
            val c = state.current
            val vote = state.voteOf(c.id)
            val saved = state.isSaved(c.id)
            val views = RemoteViews(context.packageName, R.layout.widget)
            views.setTextViewText(R.id.caption, c.caption)
            views.setTextViewText(R.id.article, c.article)
            views.setImageViewBitmap(R.id.picture, picture)
            views.setContentDescription(R.id.picture, c.caption)
            val moving = if (picture != null) Pictures.frames(context, c) else null
            views.removeAllViews(R.id.frames)
            moving?.pictures?.forEach {
                views.addView(R.id.frames, RemoteViews(context.packageName, R.layout.frame).apply { setImageViewBitmap(R.id.frame, it) })
            }
            views.setInt(R.id.frames, "setFlipInterval", moving?.interval ?: 1000)
            views.setViewVisibility(R.id.frames, if (moving != null) View.VISIBLE else View.GONE)
            if (moving != null) views.setImageViewBitmap(R.id.picture, null)
            views.setViewVisibility(R.id.problem, if (failed) View.VISIBLE else View.GONE)
            views.setImageViewResource(R.id.like, if (vote == 1) R.drawable.ic_like_on else R.drawable.ic_like)
            views.setImageViewResource(R.id.dislike, if (vote == -1) R.drawable.ic_dislike_on else R.drawable.ic_dislike)
            views.setImageViewResource(R.id.save, if (saved) R.drawable.ic_save_on else R.drawable.ic_save)
            views.setContentDescription(R.id.save, context.getString(if (saved) R.string.unsave else R.string.save))
            views.setInt(R.id.back, "setImageAlpha", if (state.canGoBack) 255 else 90)

            val open = Intent(context, MainActivity::class.java)
            views.setOnClickPendingIntent(R.id.picture, PendingIntent.getActivity(context, 0, open, FLAGS))
            views.setOnClickPendingIntent(R.id.frames, PendingIntent.getActivity(context, 0, open, FLAGS))
            views.setOnClickPendingIntent(R.id.article, PendingIntent.getActivity(context, 1, articleIntent(c), FLAGS))
            for ((view, action) in listOf(R.id.like to LIKE, R.id.dislike to DISLIKE, R.id.save to SAVE, R.id.back to BACK, R.id.next to NEXT, R.id.problem to REFRESH)) {
                views.setOnClickPendingIntent(view, broadcast(context, action, c.id))
            }
            AppWidgetManager.getInstance(context).updateAppWidget(ComponentName(context, CaptionWidget::class.java), views)
        }

        private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        private fun broadcast(context: Context, action: String, id: String?) = PendingIntent.getBroadcast(
            context, 0, Intent(context, CaptionWidget::class.java).setAction(action).putExtra("id", id), FLAGS,
        )

        /** The new caption arrives at the start of the day. The hourly update is the backup. */
        private fun wakeAtMidnight(context: Context) {
            val midnight = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
            context.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, midnight, broadcast(context, REFRESH, null))
        }
    }
}

fun articleIntent(c: Caption) = Intent(Intent.ACTION_VIEW, Uri.parse(c.articleLink))
