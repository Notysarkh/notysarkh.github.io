package io.github.notysarkh.mediamwa;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Fichier reçu par « Partager > Mediamwa » (ancienne version dans Chrome, WhatsApp, Fichiers…).
 * Android le prête un instant : on le recopie dans le cache de l'appli, puis la page le reprend avec take().
 * Un seul fichier à la fois (le dernier reçu), effacé une fois repris.
 */
@CapacitorPlugin(name = "IncomingFile")
public class IncomingFilePlugin extends Plugin {

    private static File pending;
    private static String pendingName;

    /** Garde le fichier d'un « Partager » reçu. Rend true si l'intention en contenait un. */
    static boolean keep(Activity activity, Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        Uri uri;
        if (Build.VERSION.SDK_INT >= 33) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        else uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) return false;
        File out = new File(activity.getCacheDir(), "fichier-recu");
        try (InputStream in = activity.getContentResolver().openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) return false;
            byte[] buf = new byte[65536];
            int n;
            long total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                // Garde-fou : une sauvegarde Mediamwa fait au plus quelques dizaines de Mo.
                if (total > 200L * 1024 * 1024) return false;
                os.write(buf, 0, n);
            }
        } catch (Exception e) {
            return false;
        }
        pending = out;
        pendingName = uri.getLastPathSegment();
        return true;
    }

    /** Prévient la page qu'un fichier vient d'arriver (appli déjà ouverte). */
    void announce() {
        notifyListeners("received", new JSObject(), true);
    }

    /** Rend le chemin du fichier reçu (une seule fois), ou rien. */
    @PluginMethod
    public void take(PluginCall call) {
        JSObject res = new JSObject();
        if (pending != null && pending.exists()) {
            res.put("path", pending.getAbsolutePath());
            res.put("name", pendingName);
        }
        pending = null;
        pendingName = null;
        call.resolve(res);
    }
}
