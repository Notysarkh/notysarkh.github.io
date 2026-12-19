package io.github.notysarkh.mediamwa;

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
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Sauvegarde automatique (2.0, lot B) : un fichier choisi UNE fois avec « Enregistrer dans » d'Android
 * (Google Drive, par exemple), puis réécrit par l'appli à chaque sauvegarde, sans redemander.
 * Android garde la permission d'écrire dans ce fichier (permission « persistante »).
 */
@CapacitorPlugin(name = "BackupFile")
public class BackupFilePlugin extends Plugin {

    /** Ouvre « Enregistrer dans » ; rend l'adresse du fichier, son nom et le service choisi (Drive…). */
    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", "mediamwa-sauvegarde.json"));
        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri uri = data.getData();
        ContentResolver cr = getContext().getContentResolver();
        try {
            cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            // Service qui ne garde pas la permission : l'écriture suivante échouera, l'appli le dira.
        }
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ret.put("name", displayName(cr, uri));
        ret.put("provider", uri.getAuthority());
        call.resolve(ret);
    }

    /** Réécrit tout le fichier. Erreur « permission » si Android ne permet plus d'y écrire. */
    @PluginMethod
    public void write(PluginCall call) {
        String uriText = call.getString("uri");
        String text = call.getString("text");
        if (uriText == null || text == null) {
            call.reject("missing");
            return;
        }
        Uri uri = Uri.parse(uriText);
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        ContentResolver cr = getContext().getContentResolver();
        try {
            OutputStream os;
            try {
                // « wt » : vide le fichier avant d'écrire (sinon la fin d'une ancienne version plus longue resterait).
                os = cr.openOutputStream(uri, "wt");
            } catch (IllegalArgumentException | UnsupportedOperationException e) {
                // Service qui ne connaît pas « wt » : il remplace alors le fichier entier.
                os = cr.openOutputStream(uri, "w");
            }
            if (os == null) throw new java.io.FileNotFoundException();
            try (OutputStream out = os) {
                out.write(bytes);
                out.flush();
            }
            JSObject ret = new JSObject();
            ret.put("bytes", bytes.length);
            call.resolve(ret);
        } catch (SecurityException e) {
            call.reject("permission", "permission");
        } catch (java.io.FileNotFoundException e) {
            call.reject("missing", "missing");
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "io");
        }
    }

    /** Oublie le fichier choisi (rend la permission à Android). */
    @PluginMethod
    public void forget(PluginCall call) {
        String uriText = call.getString("uri");
        if (uriText != null) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(
                    Uri.parse(uriText),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                );
            } catch (Exception e) {
                // Déjà oubliée : rien à faire.
            }
        }
        call.resolve();
    }

    private static String displayName(ContentResolver cr, Uri uri) {
        try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception e) {
            // Nom inconnu : la page affiche le service seulement.
        }
        return "";
    }
}
