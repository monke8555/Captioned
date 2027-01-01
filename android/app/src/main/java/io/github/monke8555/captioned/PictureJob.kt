package io.github.monke8555.captioned

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build

/**
 * Loads the widget's picture when that didn't work at once. Android often keeps a widget off the internet
 * while its app is closed, but a job gets to use it, and waits for a connection if there is none.
 */
class PictureJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        CaptionWidget.retry(this) { loaded -> jobFinished(params, !loaded) }
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        fun schedule(context: Context) {
            val job = JobInfo.Builder(1, ComponentName(context, PictureJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(15_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            val jobs = context.getSystemService(JobScheduler::class.java)
            // An urgent job works even with battery saver on, but Android only allows so many a day.
            val isUrgent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                jobs.schedule(job.setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS
            if (isUrgent) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) job.setExpedited(false)
            jobs.schedule(job.build())
        }
    }
}
