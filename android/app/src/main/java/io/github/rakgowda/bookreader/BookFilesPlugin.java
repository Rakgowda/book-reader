package io.github.rakgowda.bookreader;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Finds the EPUB and PDF files on the device, for the reader's library. The page reads a file it
 * opens through Capacitor's local file route, so this only lists them.
 *
 * Android 11 and later only let an app look through shared storage with "All files access",
 * which the person turns on in Settings; before that, the storage permission is enough.
 */
@CapacitorPlugin(
    name = "BookFiles",
    permissions = { @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }) }
)
public class BookFilesPlugin extends Plugin {

    private static final int MAX_FILES = 5000;
    private static final int MAX_FOLDERS = 40000;
    private static final int MAX_DEPTH = 14;

    private boolean hasAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return getPermissionState("storage") == PermissionState.GRANTED;
    }

    private JSObject accessState() {
        JSObject result = new JSObject();
        result.put("granted", hasAccess());
        result.put("settings", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R);
        return result;
    }

    @PluginMethod
    public void access(PluginCall call) {
        call.resolve(accessState());
    }

    /** Asks for access: the All files access screen in Settings, or the permission prompt. */
    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (hasAccess()) {
            call.resolve(accessState());
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            try {
                startActivityForResult(call, intent, "accessResult");
            } catch (ActivityNotFoundException e) {
                startActivityForResult(call, new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), "accessResult");
            }
        } else {
            requestPermissionForAlias("storage", call, "permissionResult");
        }
    }

    @ActivityCallback
    private void accessResult(PluginCall call, ActivityResult result) {
        if (call != null) call.resolve(accessState());
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        call.resolve(accessState());
    }

    /** Lists the books on every storage volume: { files: [{ path, name, size, modified }], roots: [{ path, label }] }. */
    @PluginMethod
    public void scan(PluginCall call) {
        if (!hasAccess()) {
            call.reject("The app isn't allowed to see the files on this device.", "NO_ACCESS");
            return;
        }
        new Thread(() -> {
            JSArray files = new JSArray();
            JSArray roots = new JSArray();
            int[] folders = { 0 };
            List<File> volumes = storageRoots();
            for (int i = 0; i < volumes.size(); i++) {
                File root = volumes.get(i);
                JSObject entry = new JSObject();
                entry.put("path", root.getAbsolutePath());
                entry.put("label", i == 0 ? "Internal storage" : "SD card");
                roots.put(entry);
                walk(root, 0, files, folders);
            }
            JSObject result = new JSObject();
            result.put("files", files);
            result.put("roots", roots);
            call.resolve(result);
        }).start();
    }

    /** The shared storage, then the root of each other volume, such as an SD card. */
    private List<File> storageRoots() {
        List<File> roots = new ArrayList<>();
        roots.add(Environment.getExternalStorageDirectory());
        for (File dir : getContext().getExternalFilesDirs(null)) {
            if (dir == null) continue;
            String path = dir.getAbsolutePath();
            int app = path.indexOf("/Android/data/");
            if (app <= 0) continue;
            File root = new File(path.substring(0, app));
            if (!roots.contains(root)) roots.add(root);
        }
        return roots;
    }

    private void walk(File dir, int depth, JSArray out, int[] folders) {
        if (depth > MAX_DEPTH || out.length() >= MAX_FILES || ++folders[0] > MAX_FOLDERS) return;
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File file : list) {
            String name = file.getName();
            if (name.startsWith(".")) continue;
            if (file.isDirectory()) {
                if (depth == 0 && name.equals("Android")) {
                    // Apps' own files are private, except their shared media (WhatsApp's documents are there).
                    File media = new File(file, "media");
                    if (media.isDirectory()) walk(media, depth + 1, out, folders);
                    continue;
                }
                walk(file, depth + 1, out, folders);
            } else {
                String lower = name.toLowerCase(Locale.ROOT);
                if ((lower.endsWith(".epub") || lower.endsWith(".pdf")) && file.length() > 0) {
                    JSObject entry = new JSObject();
                    entry.put("path", file.getAbsolutePath());
                    entry.put("name", name);
                    entry.put("size", file.length());
                    entry.put("modified", file.lastModified());
                    out.put(entry);
                    if (out.length() >= MAX_FILES) return;
                }
            }
        }
    }
}
