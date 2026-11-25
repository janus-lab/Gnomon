package com.nomie6.personal;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;

/**
 * "Save backup to..." for the Android app.
 *
 * Opens Android's document-creation screen (ACTION_CREATE_DOCUMENT), so the user picks
 * the folder and file name. Then copies a file that Nomie already wrote and verified in
 * its cache folder to that document, reads the document back and returns its size and
 * SHA-256. The JavaScript side compares them with the checksum it wrote, so "saved"
 * means "the copy at the destination is complete and identical" (unlike the share
 * sheet, which cannot tell whether the receiving app kept the file).
 *
 * The source must be inside the app's cache folder. Nothing else is read or written.
 */
@CapacitorPlugin(name = "NomieDocuments")
public class DocumentSaverPlugin extends Plugin {

    @PluginMethod
    public void saveToDocument(PluginCall call) {
        String source = call.getString("source");
        String filename = call.getString("filename", "nomie-backup.json");
        String mimeType = call.getString("mimeType", "application/json");
        try {
            File src = cacheFile(source);
            if (!src.isFile()) {
                call.reject("The backup file to save was not found: " + source);
                return;
            }
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, intent, "documentCreated");
    }

    @ActivityCallback
    private void documentCreated(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("saved", false);
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        final Uri uri = data.getData();
        final String source = call.getString("source");
        // File work off the main thread
        new Thread(() -> {
            try {
                File src = cacheFile(source);
                ContentResolver resolver = getContext().getContentResolver();
                String sourceSha = sha256(new FileInputStream(src));
                long written = copy(src, resolver, uri);
                InputStream in = resolver.openInputStream(uri);
                if (in == null) throw new Exception("The saved file could not be opened to check it.");
                long[] readBytes = new long[1];
                String destinationSha = sha256(in, readBytes);

                JSObject out = new JSObject();
                out.put("saved", true);
                out.put("cancelled", false);
                out.put("uri", uri.toString());
                out.put("name", displayName(resolver, uri));
                out.put("bytesWritten", written);
                out.put("bytes", readBytes[0]);
                out.put("sourceSha256", sourceSha);
                out.put("sha256", destinationSha);
                call.resolve(out);
            } catch (Exception e) {
                call.reject("The backup could not be written to the chosen place: " + e.getMessage());
            }
        }).start();
    }

    private File cacheFile(String relative) throws Exception {
        if (relative == null || relative.isEmpty()) throw new Exception("No source file given.");
        File cache = getContext().getCacheDir().getCanonicalFile();
        File file = new File(cache, relative).getCanonicalFile();
        if (!file.getPath().startsWith(cache.getPath() + File.separator)) {
            throw new Exception("Only files in the app cache can be saved.");
        }
        return file;
    }

    private long copy(File src, ContentResolver resolver, Uri uri) throws Exception {
        OutputStream out;
        try {
            out = resolver.openOutputStream(uri, "wt"); // truncate an existing file
        } catch (FileNotFoundException | IllegalArgumentException | UnsupportedOperationException e) {
            out = resolver.openOutputStream(uri, "w"); // some providers have no "wt"; the check below catches leftovers
        }
        if (out == null) throw new Exception("The chosen place cannot be written.");
        long total = 0;
        try (InputStream in = new FileInputStream(src); OutputStream o = out) {
            byte[] buffer = new byte[64 * 1024];
            int n;
            while ((n = in.read(buffer)) != -1) {
                o.write(buffer, 0, n);
                total += n;
            }
            o.flush();
        }
        return total;
    }

    private static String sha256(InputStream input) throws Exception {
        return sha256(input, new long[1]);
    }

    private static String sha256(InputStream input, long[] count) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = input) {
            byte[] buffer = new byte[64 * 1024];
            int n;
            while ((n = in.read(buffer)) != -1) {
                digest.update(buffer, 0, n);
                count[0] += n;
            }
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    private static String displayName(ContentResolver resolver, Uri uri) {
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        }
        return uri.getLastPathSegment();
    }
}
