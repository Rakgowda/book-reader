package io.github.rakgowda.bookreader;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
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
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Finds the EPUB and PDF files on the device, for the reader's library. The page reads a file it
 * opens through Capacitor's local file route, so this only lists them.
 *
 * Android 11 and later only let an app look through shared storage with "All files access",
 * which the person turns on in Settings; before that, the storage permission is enough.
 *
 * Google Play doesn't let a reading app ask for that access, so the build that goes there doesn't
 * have it in its manifest. In that one the person chooses folders and files, with Android's own
 * picker, and this lists the books in them. The app may read those from then on, and nothing else.
 */
@CapacitorPlugin(
    name = "BookFiles",
    permissions = { @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }) }
)
public class BookFilesPlugin extends Plugin {

    private static final int MAX_FILES = 5000;
    private static final int MAX_FOLDERS = 40000;
    private static final int MAX_DEPTH = 14;

    private Boolean choosing;

    /** Whether folders and files are chosen, as this build can't ask to see all of them. */
    private boolean choosing() {
        if (choosing == null) {
            choosing = true;
            try {
                PackageInfo app = getContext()
                    .getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), PackageManager.GET_PERMISSIONS);
                if (app.requestedPermissions != null) {
                    choosing = !Arrays.asList(app.requestedPermissions).contains(Manifest.permission.MANAGE_EXTERNAL_STORAGE);
                }
            } catch (PackageManager.NameNotFoundException ignored) {
                // it's this app, so it's there
            }
        }
        return choosing;
    }

    private boolean hasAccess() {
        if (choosing()) return !chosen().isEmpty();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return getPermissionState("storage") == PermissionState.GRANTED;
    }

    private JSObject accessState() {
        JSObject result = new JSObject();
        result.put("granted", hasAccess());
        result.put("settings", !choosing() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R);
        result.put("choosing", choosing());
        if (choosing()) {
            JSArray folders = new JSArray();
            int files = 0;
            for (Uri uri : chosen()) {
                if (!DocumentsContract.isTreeUri(uri)) {
                    files++;
                    continue;
                }
                JSObject folder = new JSObject();
                folder.put("uri", uri.toString());
                folder.put("name", folderName(uri));
                folders.put(folder);
            }
            result.put("folders", folders);
            result.put("files", files);
        }
        return result;
    }

    @PluginMethod
    public void access(PluginCall call) {
        call.resolve(accessState());
    }

    /** Asks for access: the All files access screen in Settings, or the permission prompt. */
    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (choosing() || hasAccess()) {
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
        if (choosing()) {
            new Thread(() -> call.resolve(scanChosen())).start();
            return;
        }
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

    /* ----- Folders and files the person chooses ----- */

    /** Everything chosen so far, the first chosen first. */
    private List<Uri> chosen() {
        List<UriPermission> kept = new ArrayList<>(getContext().getContentResolver().getPersistedUriPermissions());
        kept.sort(Comparator.comparingLong(UriPermission::getPersistedTime));
        List<Uri> uris = new ArrayList<>();
        for (UriPermission permission : kept) if (permission.isReadPermission()) uris.add(permission.getUri());
        return uris;
    }

    @PluginMethod
    public void chooseFolder(PluginCall call) {
        choose(call, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "Documents");
    }

    @PluginMethod
    public void chooseFiles(PluginCall call) {
        choose(
            call,
            new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*")
                // Some apps save an EPUB file without saying it's one
                .putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/epub+zip", "application/pdf", "application/octet-stream" })
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true),
            "Download"
        );
    }

    /** Shows the picker, at one of the device's own folders if it's there. */
    private void choose(PluginCall call, Intent intent, String startIn) {
        intent.putExtra(
            DocumentsContract.EXTRA_INITIAL_URI,
            DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + startIn)
        );
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "chosenResult");
        } catch (ActivityNotFoundException e) {
            call.reject("This device has no way to choose files.", "NO_PICKER");
        }
    }

    @ActivityCallback
    private void chosenResult(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        boolean picked = result.getResultCode() == Activity.RESULT_OK && data != null;
        if (picked) {
            ClipData several = data.getClipData();
            if (several != null) for (int i = 0; i < several.getItemCount(); i++) keep(several.getItemAt(i).getUri());
            else keep(data.getData());
        }
        // There's no call left if Android closed the app while the picker was open. What was chosen is
        // kept all the same, and found by the next scan.
        if (call != null) call.resolve(accessState().put("picked", picked));
    }

    private void keep(Uri uri) {
        if (uri == null) return;
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException ignored) {
            // the app it's in doesn't let others keep its files
        }
    }

    /** Takes a folder off the list, or with no "uri" the files chosen one by one. */
    @PluginMethod
    public void forget(PluginCall call) {
        String folder = call.getString("uri", "");
        for (Uri uri : chosen()) {
            if (folder.isEmpty() ? !DocumentsContract.isTreeUri(uri) : uri.toString().equals(folder)) {
                getContext().getContentResolver().releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
        }
        call.resolve(accessState());
    }

    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE,
        Document.COLUMN_LAST_MODIFIED,
    };

    private String folderName(Uri tree) {
        String id = DocumentsContract.getTreeDocumentId(tree);
        try (Cursor row = query(DocumentsContract.buildDocumentUriUsingTree(tree, id))) {
            if (row != null && row.moveToFirst() && row.getString(1) != null) return row.getString(1);
        }
        return id.substring(Math.max(id.lastIndexOf('/'), id.lastIndexOf(':')) + 1); // "primary:Documents/Books"
    }

    private Cursor query(Uri uri) {
        ContentResolver resolver = getContext().getContentResolver();
        try {
            return resolver.query(uri, COLUMNS, null, null, null);
        } catch (RuntimeException e) { // it was deleted, or its storage was taken out
            return null;
        }
    }

    /**
     * As for a scan of everything, with each file's "uri" to read it by. The paths are only to tell
     * the files apart and to say which folder they're in.
     */
    private JSObject scanChosen() {
        JSArray files = new JSArray();
        JSArray roots = new JSArray();
        for (Uri uri : chosen()) {
            if (DocumentsContract.isTreeUri(uri)) {
                roots.put(new JSObject().put("path", uri.toString()).put("label", folderName(uri)));
                walkTree(uri, files);
            } else {
                try (Cursor row = query(uri)) {
                    if (row != null && row.moveToFirst()) addBook(files, row, "files/" + Uri.encode(uri.toString()), uri);
                }
            }
        }
        roots.put(new JSObject().put("path", "files").put("label", "Files you chose"));
        return new JSObject().put("files", files).put("roots", roots);
    }

    private static final class Folder {

        final String id;
        final String path;
        final int depth;

        Folder(String id, String path, int depth) {
            this.id = id;
            this.path = path;
            this.depth = depth;
        }
    }

    private void walkTree(Uri tree, JSArray out) {
        ArrayDeque<Folder> waiting = new ArrayDeque<>();
        waiting.add(new Folder(DocumentsContract.getTreeDocumentId(tree), tree.toString(), 0));
        for (int folders = 0; !waiting.isEmpty() && folders < MAX_FOLDERS; folders++) {
            Folder folder = waiting.remove();
            try (Cursor rows = query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder.id))) {
                while (rows != null && rows.moveToNext()) {
                    if (out.length() >= MAX_FILES) return;
                    String name = rows.getString(1);
                    if (name == null || name.startsWith(".")) continue;
                    String path = folder.path + "/" + name.replace('/', '_');
                    if (Document.MIME_TYPE_DIR.equals(rows.getString(2))) {
                        if (folder.depth < MAX_DEPTH) waiting.add(new Folder(rows.getString(0), path, folder.depth + 1));
                    } else {
                        addBook(out, rows, path, DocumentsContract.buildDocumentUriUsingTree(tree, rows.getString(0)));
                    }
                }
            }
        }
    }

    private void addBook(JSArray out, Cursor row, String path, Uri uri) {
        String name = row.getString(1);
        String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
        if (!lower.endsWith(".epub") && !lower.endsWith(".pdf")) return;
        JSObject entry = new JSObject();
        entry.put("path", path);
        entry.put("uri", uri.toString());
        entry.put("name", name);
        entry.put("size", row.getLong(3));
        entry.put("modified", row.getLong(4));
        out.put(entry);
    }

    /* ----- Everything on the device ----- */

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
