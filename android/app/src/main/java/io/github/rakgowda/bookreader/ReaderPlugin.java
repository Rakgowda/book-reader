package io.github.rakgowda.bookreader;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * What the reader's page can't do in Android's web view by itself: show what's being read aloud on
 * the lock screen and keep reading with the screen off (see ReadingService), say a word with the
 * system's voices, share text with another app, save a file where you choose, take the books
 * opened from other apps, and keep a secret (the API key for Claude).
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

    /* ----- Saving a file (a backup) where you choose ----- */

    private Uri savingTo;
    private OutputStream saving;

    /** Asks where to save a file. The page then writes it piece by piece, as a backup can be big. */
    @PluginMethod
    public void saveFile(PluginCall call) {
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name", "file"));
        try {
            startActivityForResult(call, create, "savePlaceChosen");
        } catch (RuntimeException e) {
            call.reject("There’s no app here to choose a place with", e);
        }
    }

    @ActivityCallback
    private void savePlaceChosen(PluginCall call, ActivityResult result) {
        if (call == null) return; // the app was closed meanwhile
        Intent data = result.getData();
        Uri uri = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        synchronized (this) {
            finishSaving(false);
            try {
                saving = getContext().getContentResolver().openOutputStream(uri);
                if (saving == null) throw new IOException("no stream");
                savingTo = uri;
            } catch (IOException | RuntimeException e) {
                call.reject("The file can’t be written there", (Exception) e);
                return;
            }
        }
        call.resolve(new JSObject().put("cancelled", false));
    }

    @PluginMethod
    public synchronized void writeFile(PluginCall call) {
        try {
            if (saving == null) throw new IOException("nothing is being saved");
            saving.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("The file couldn’t be written", (Exception) e);
        }
    }

    /** Finishes the file or, unless `keep`, removes it: half a backup is no use. */
    @PluginMethod
    public synchronized void closeFile(PluginCall call) {
        if (finishSaving(Boolean.TRUE.equals(call.getBoolean("keep", false)))) call.resolve();
        else call.reject("The file couldn’t be finished");
    }

    private synchronized boolean finishSaving(boolean keep) {
        if (saving == null) return true;
        boolean ok = true;
        try {
            saving.close();
        } catch (IOException e) {
            ok = false;
        }
        saving = null;
        if (!keep) {
            try {
                DocumentsContract.deleteDocument(getContext().getContentResolver(), savingTo);
            } catch (IOException | RuntimeException ignored) {
                // it stays, then
            }
        }
        savingTo = null;
        return ok;
    }

    /* ----- Books opened from other apps ----- */

    private final List<JSObject> handed = new ArrayList<>(); // copied, and not yet fetched by the page
    private int handedFailed;
    private int copying;
    private boolean asked;

    // Called with the intent that started the app, and with each one while it's open.
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return; // not again, from Recents
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) uri = sharedFile(intent);
        if (uri == null) return;
        Uri book = uri;
        synchronized (handed) {
            copying++;
        }
        // The other app lets this one read the file only for now, so it's copied right away.
        new Thread(() -> {
            JSObject copy = null;
            try {
                copy = copyOf(book);
            } catch (IOException | RuntimeException e) {
                android.util.Log.w("BookReader", "Could not read the file", e);
            }
            synchronized (handed) {
                if (copy == null) handedFailed++;
                else handed.add(copy);
                copying--;
                handed.notifyAll();
                if (!asked) return; // the page is still loading, and asks when it has
            }
            bridge.triggerWindowJSEvent("readerHanded", "{}");
        }).start();
    }

    @SuppressWarnings("deprecation")
    private static Uri sharedFile(Intent intent) {
        return Build.VERSION.SDK_INT >= 33
            ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
            : (Uri) intent.getParcelableExtra(Intent.EXTRA_STREAM);
    }

    private JSObject copyOf(Uri uri) throws IOException {
        // Another app could name a file of this app's own, to have it opened here.
        if (ContentResolver.SCHEME_FILE.equals(uri.getScheme())) {
            String path = uri.getPath() == null ? "" : new File(uri.getPath()).getCanonicalPath();
            if (path.startsWith(getContext().getDataDir().getCanonicalPath() + File.separator)) throw new IOException("a file of the app's own");
        }
        ContentResolver resolver = getContext().getContentResolver();
        String name = nameOf(resolver, uri);
        File folder = new File(getContext().getCacheDir(), "handed");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("no room");
        File copy = File.createTempFile("book", null, folder);
        try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(copy)) {
            if (in == null) throw new IOException("no stream");
            byte[] buffer = new byte[1 << 16];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        } catch (IOException | RuntimeException e) {
            copy.delete();
            throw e;
        }
        return new JSObject().put("path", copy.getPath()).put("name", name);
    }

    private static String nameOf(ContentResolver resolver, Uri uri) {
        if (ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) return cursor.getString(0);
            } catch (RuntimeException ignored) {
                // then by its address
            }
        }
        String last = uri.getLastPathSegment();
        return last == null ? "" : last.substring(last.lastIndexOf('/') + 1);
    }

    /** The books opened from other apps since the last time: { files: [{ path, name }], failed }. */
    @PluginMethod
    public void handed(PluginCall call) {
        JSArray files = new JSArray();
        int failed;
        synchronized (handed) {
            asked = true;
            try {
                while (copying > 0) handed.wait(); // one is on its way
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            for (JSObject file : handed) files.put(file);
            handed.clear();
            failed = handedFailed;
            handedFailed = 0;
        }
        call.resolve(new JSObject().put("files", files).put("failed", failed));
    }

    /** The page has read a copy, and keeps the book itself. */
    @PluginMethod
    public void handedRead(PluginCall call) {
        File copy = new File(call.getString("path", ""));
        if (new File(getContext().getCacheDir(), "handed").equals(copy.getParentFile())) copy.delete();
        call.resolve();
    }

    /* ----- The API key for Claude (see Secret) ----- */

    /** Keeps `value` when it's given ("" forgets it); either way, gives back what's kept. */
    @PluginMethod
    public void secret(PluginCall call) {
        try {
            String value = call.getString("value");
            if (value != null) Secret.write(getContext(), value);
            call.resolve(new JSObject().put("value", Secret.read(getContext())));
        } catch (IOException | GeneralSecurityException | RuntimeException e) {
            call.reject("The key couldn't be kept on this device", e);
        }
    }

    @Override
    protected void handleOnDestroy() {
        finishSaving(false);
        ReadingService.setControls(null);
        ReadingService.stop();
        if (tts != null) tts.shutdown();
        super.handleOnDestroy();
    }
}
