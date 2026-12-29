package io.github.rakgowda.bookreader;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * What the reader's page can't do in Android's web view by itself: show what's being read aloud on
 * the lock screen and keep reading with the screen off (see ReadingService), say a word with the
 * system's voices, and share text with another app.
 */
@CapacitorPlugin(name = "Reader")
public class ReaderPlugin extends Plugin {

    /* ----- Reading aloud ----- */

    private String coverShown = "";
    private Bitmap cover;

    @Override
    public void load() {
        getActivity().runOnUiThread(() ->
            ReadingService.setControls(action -> bridge.triggerWindowJSEvent("readerControl", new JSObject().put("action", action).toString()))
        );
    }

    @PluginMethod
    public void session(PluginCall call) {
        ReadingService.Reading now = new ReadingService.Reading();
        now.title = call.getString("title", "");
        now.artist = call.getString("artist", "");
        now.chapter = call.getString("chapter", "");
        now.playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        now.cover = coverFrom(call.getString("cover", ""));
        getActivity().runOnUiThread(() -> {
            try {
                ReadingService.show(getContext(), now);
                call.resolve();
            } catch (RuntimeException e) { // Android doesn't let an app in the background start it
                call.reject("The reading can’t be shown on the lock screen", e);
            }
        });
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ReadingService.stop();
            call.resolve();
        });
    }

    // The cover comes as a data URL.
    private synchronized Bitmap coverFrom(String url) {
        if (url.equals(coverShown)) return cover;
        coverShown = url;
        cover = null;
        int comma = url.indexOf(',');
        if (comma > 0) {
            try {
                byte[] bytes = Base64.decode(url.substring(comma + 1), Base64.DEFAULT);
                cover = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            } catch (IllegalArgumentException ignored) {
                // no picture, then
            }
        }
        return cover;
    }

    /* ----- The system's voices ----- */

    private TextToSpeech tts;
    private boolean ttsReady;
    private List<Runnable> waitingForTts = new ArrayList<>(); // null once the voices are ready, or known not to be
    private PluginCall speaking;
    private int utterances;

    private synchronized void withTts(Runnable task) {
        if (waitingForTts == null) {
            task.run();
            return;
        }
        waitingForTts.add(task);
        if (tts != null) return;
        tts = new TextToSpeech(getContext(), (status) -> {
            List<Runnable> tasks;
            synchronized (this) {
                ttsReady = status == TextToSpeech.SUCCESS;
                tasks = waitingForTts;
                waitingForTts = null;
            }
            if (tasks != null) for (Runnable waiting : tasks) waiting.run();
        });
        tts.setOnUtteranceProgressListener(
            new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {}

                @Override
                public void onDone(String id) {
                    finishSpeaking(id, null);
                }

                @Override
                public void onStop(String id, boolean interrupted) {
                    finishSpeaking(id, null);
                }

                @Override
                public void onError(String id) {
                    finishSpeaking(id, "The voice couldn’t say this");
                }

                @Override
                public void onError(String id, int code) {
                    onError(id);
                }
            }
        );
    }

    private synchronized void finishSpeaking(String id, String error) {
        if (speaking == null || (id != null && !id.equals(String.valueOf(utterances)))) return;
        PluginCall call = speaking;
        speaking = null;
        if (error == null) call.resolve();
        else call.reject(error);
    }

    private boolean speaks(Locale language) {
        return ttsReady && tts.isLanguageAvailable(language) >= TextToSpeech.LANG_AVAILABLE;
    }

    @PluginMethod
    public void canSpeak(PluginCall call) {
        Locale language = Locale.forLanguageTag(call.getString("lang", "en"));
        withTts(() -> call.resolve(new JSObject().put("can", speaks(language))));
    }

    /** Says some text, and answers when it's been said. */
    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        Locale language = Locale.forLanguageTag(call.getString("lang", "en"));
        withTts(() -> {
            if (!speaks(language)) {
                call.reject("There’s no voice for this language");
                return;
            }
            finishSpeaking(null, null); // whatever was being said
            String id;
            synchronized (this) {
                speaking = call;
                id = String.valueOf(++utterances);
            }
            tts.setLanguage(language);
            tts.setSpeechRate(0.9f);
            if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), id) != TextToSpeech.SUCCESS) {
                finishSpeaking(id, "The voice couldn’t say this");
            }
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (tts != null) tts.stop();
        finishSpeaking(null, null);
        call.resolve();
    }

    /* ----- Sharing ----- */

    @PluginMethod
    public void share(PluginCall call) {
        String title = call.getString("title", "");
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT, title)
            .putExtra(Intent.EXTRA_TITLE, title)
            .putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
        try {
            getActivity().startActivity(Intent.createChooser(send, title));
            call.resolve();
        } catch (RuntimeException e) { // more text than Android passes between apps
            call.reject("This couldn’t be shared", e);
        }
    }

    @Override
    protected void handleOnDestroy() {
        ReadingService.setControls(null);
        ReadingService.stop();
        if (tts != null) tts.shutdown();
        super.handleOnDestroy();
    }
}
