package io.github.rakgowda.bookreader;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Keeps a book being read aloud with the screen off or another app in front, and shows it on the
 * lock screen and in the notifications, with buttons to pause it and to go a sentence back or on.
 * Headphone and car buttons work through the same media session.
 *
 * The page does the reading and makes the sound. This service only keeps the app running while it
 * does, and passes the buttons on to the page (see ReaderPlugin). The page's sound asks Android
 * for the audio focus itself, so it already stops for a call or for another app's sound.
 */
public class ReadingService extends Service {

    /** What the page says is being read. */
    static final class Reading {

        String title = "";
        String artist = "";
        String chapter = "";
        boolean playing;
        Bitmap cover;
    }

    interface Controls {
        void onControl(String action);
    }

    private static final String CHANNEL = "reading";
    private static final int NOTIFICATION = 1;
    private static final long LONGEST = 6 * 60 * 60 * 1000L; // the wake lock's limit, in case something goes wrong

    // All of these are used on the main thread only.
    private static ReadingService running;
    private static Reading reading; // null when nothing is
    private static Controls controls;

    private MediaSession session;
    private PowerManager.WakeLock wakeLock;
    private boolean listeningForHeadphones;

    private final BroadcastReceiver headphonesUnplugged = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            send("pause");
        }
    };

    static void setControls(Controls handler) {
        controls = handler;
    }

    /** Starts the service, or updates what it shows. */
    static void show(Context context, Reading now) {
        reading = now;
        if (running != null) {
            running.update();
        } else {
            context.startForegroundService(new Intent(context, ReadingService.class));
        }
    }

    static void stop() {
        reading = null;
        if (running != null) running.finish();
    }

    private static void send(String action) {
        if (controls != null) controls.onControl(action);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.reading_channel), NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);

        wakeLock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BookReader:reading");
        wakeLock.setReferenceCounted(false);

        session = new MediaSession(this, "BookReader");
        session.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    send("play");
                }

                @Override
                public void onPause() {
                    send("pause");
                }

                @Override
                public void onSkipToNext() {
                    send("next");
                }

                @Override
                public void onSkipToPrevious() {
                    send("previous");
                }

                @Override
                public void onStop() {
                    send("stop");
                }
            }
        );
        session.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        // Android wants the notification up as soon as the service starts, even if it's no longer needed.
        update();
        if (reading == null) finish();
        else if (action != null) send(action); // a button on the notification
        return START_NOT_STICKY;
    }

    private void update() {
        Reading now = reading == null ? new Reading() : reading;
        String title = now.chapter.isEmpty() ? now.title : now.chapter;
        String text = now.chapter.isEmpty() ? now.artist : now.title;

        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, text)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, now.title)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, -1);
        if (now.cover != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, now.cover);
        session.setMetadata(metadata.build());
        session.setPlaybackState(
            new PlaybackState.Builder()
                .setActions(
                    PlaybackState.ACTION_PLAY |
                        PlaybackState.ACTION_PAUSE |
                        PlaybackState.ACTION_PLAY_PAUSE |
                        PlaybackState.ACTION_SKIP_TO_NEXT |
                        PlaybackState.ACTION_SKIP_TO_PREVIOUS |
                        PlaybackState.ACTION_STOP
                )
                .setState(now.playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                .build()
        );

        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_reading)
            .setContentTitle(title)
            .setContentText(text)
            .setLargeIcon(now.cover)
            .setContentIntent(openApp())
            .setDeleteIntent(button("stop", 4))
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(false)
            .setOnlyAlertOnce(true)
            .setOngoing(now.playing)
            .addAction(action(android.R.drawable.ic_media_previous, R.string.reading_back, "previous", 1))
            .addAction(
                now.playing
                    ? action(android.R.drawable.ic_media_pause, R.string.reading_pause, "pause", 2)
                    : action(android.R.drawable.ic_media_play, R.string.reading_play, "play", 2)
            )
            .addAction(action(android.R.drawable.ic_media_next, R.string.reading_next, "next", 3))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION, builder.build());
        }

        if (now.playing) wakeLock.acquire(LONGEST);
        else if (wakeLock.isHeld()) wakeLock.release();
        listenForHeadphones(now.playing);
    }

    private PendingIntent openApp() {
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent button(String action, int id) {
        Intent intent = new Intent(this, ReadingService.class).setAction(action);
        return PendingIntent.getService(this, id, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification.Action action(int icon, int label, String action, int id) {
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), getString(label), button(action, id)).build();
    }

    // Unplugging headphones stops the reading, rather than going on out loud.
    private void listenForHeadphones(boolean listen) {
        if (listen == listeningForHeadphones) return;
        listeningForHeadphones = listen;
        if (!listen) {
            unregisterReceiver(headphonesUnplugged);
            return;
        }
        IntentFilter unplugged = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(headphonesUnplugged, unplugged, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(headphonesUnplugged, unplugged);
        }
    }

    private void finish() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** The app was swiped away, and the page with it. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        reading = null;
        finish();
    }

    @Override
    public void onDestroy() {
        running = null;
        listenForHeadphones(false);
        if (wakeLock.isHeld()) wakeLock.release();
        session.setActive(false);
        session.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
