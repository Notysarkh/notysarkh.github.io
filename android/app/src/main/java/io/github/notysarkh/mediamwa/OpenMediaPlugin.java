package io.github.notysarkh.mediamwa;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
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
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONException;

/**
 * Un média du serveur de la maison, ouvert dans une appli déjà installée (03/01/2027, services/openMedia.ts).
 * Film : l'appli vidéo reçoit son adresse, sans le jeton, et dit en se fermant où on en était.
 * Livre : le fichier est téléchargé ici (le jeton ne sort pas de MediaMwa), puis confié à la liseuse.
 * Le choix de l'appli, et « Toujours », sont ceux d'Android.
 */
@CapacitorPlugin(name = "OpenMedia")
public class OpenMediaPlugin extends Plugin {

    private static final ExecutorService QUEUE = Executors.newSingleThreadExecutor();
    private static final int TIMEOUT = 15_000;
    /** Place à laisser libre sur le téléphone. */
    private static final long SPARE = 200_000_000L;
    /** Le téléchargement en cours : un nouveau, ou un abandon, change ce numéro. */
    private final AtomicInteger current = new AtomicInteger();

    // --- Film, épisode ---

    /** id, url, title, position et length (ms), started (heure du départ). Les noms d'« extras » sont ceux de VLC, MX Player, Just Player et mpv. */
    @PluginMethod
    public void video(PluginCall call) {
        String url = call.getString("url", "");
        if (!isWeb(url)) {
            call.reject("Adresse refusée");
            return;
        }
        int position = Math.max(0, call.getInt("position", 0));
        Intent view = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(Uri.parse(url), "video/*")
            .putExtra("title", call.getString("title", ""))
            .putExtra("position", position)
            // VLC reprend sinon là où lui s'était arrêté.
            .putExtra("from_start", position == 0)
            .putExtra("return_result", true);
        try {
            startActivityForResult(call, view, "videoClosed");
        } catch (ActivityNotFoundException | SecurityException e) {
            call.reject("Aucune appli", "noApp");
        }
    }

    /** L'appli vidéo est refermée. Si Android a fermé MediaMwa entre-temps, la page le reçoit par « appRestoredResult ». */
    @ActivityCallback
    private void videoClosed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Bundle extras = data == null ? null : data.getExtras();
        // La demande repart avec la réponse : la page qui la reçoit n'est pas toujours celle qui l'a faite.
        JSObject answer = new JSObject();
        answer.put("id", call.getString("id", ""));
        answer.put("from", call.getInt("position", 0));
        answer.put("length", call.getInt("length", 0));
        answer.put("started", call.getData().optLong("started", 0));
        answer.put("position", number(extras, "extra_position", "position"));
        answer.put("ended", extras != null && "playback_completion".equals(extras.getString("end_by")));
        answer.put("vlc", data != null && "org.videolan.vlc.player.result".equals(data.getAction()));
        call.resolve(answer);
    }

    /** Selon l'appli, un entier court ou long. Absent : -1. */
    private static long number(Bundle extras, String... names) {
        if (extras == null) return -1;
        for (String name : names) {
            long value = extras.getLong(name, -1);
            if (value < 0) value = extras.getInt(name, -1);
            if (value >= 0) return value;
        }
        return -1;
    }

    // --- Livre, BD ---

    /** url, authorization, id, name (nom du fichier), types (du plus précis au plus large). */
    @PluginMethod
    public void book(PluginCall call) {
        String url = call.getString("url", "");
        String id = call.getString("id", "");
        String name = new File(call.getString("name", "")).getName();
        if (!isWeb(url) || !id.matches("[A-Za-z0-9-]+") || name.isEmpty() || name.startsWith(".")) {
            call.reject("Adresse refusée");
            return;
        }
        String authorization = call.getString("authorization", "");
        int mine = current.incrementAndGet();
        QUEUE.execute(() -> {
            File folder = new File(getContext().getCacheDir(), "livres");
            File file = new File(new File(folder, id), name);
            try {
                if (!file.exists()) {
                    // Un seul livre gardé : le précédent laisse sa place.
                    delete(folder);
                    String refused = download(url, authorization, file, mine);
                    if (refused != null) {
                        call.reject("Téléchargement refusé", refused);
                        return;
                    }
                }
                if (mine != current.get()) {
                    call.reject("Abandonné", "cancelled");
                    return;
                }
                getActivity().runOnUiThread(() -> show(call, file));
            } catch (IOException | RuntimeException e) {
                call.reject("Téléchargement interrompu", mine == current.get() ? "network" : "cancelled");
            }
        });
    }

    @PluginMethod
    public void cancelBook(PluginCall call) {
        current.incrementAndGet();
        call.resolve();
    }

    /** Rend le refus (« 403 », « space », « cancelled »), ou null. Le fichier n'a son nom qu'une fois entier. */
    private String download(String url, String authorization, File file, int mine) throws IOException {
        HttpURLConnection link = (HttpURLConnection) new URL(url).openConnection();
        // Une redirection emmènerait le jeton ailleurs.
        link.setInstanceFollowRedirects(false);
        link.setConnectTimeout(TIMEOUT);
        link.setReadTimeout(TIMEOUT);
        link.setRequestProperty("Authorization", authorization);
        // Sans compression : la taille annoncée est celle du fichier.
        link.setRequestProperty("Accept-Encoding", "identity");
        File part = new File(file.getPath() + ".part");
        try {
            int status = link.getResponseCode();
            if (status != 200) return String.valueOf(status);
            long total = link.getContentLengthLong();
            if (getContext().getCacheDir().getUsableSpace() < Math.max(0, total) + SPARE) return "space";
            file.getParentFile().mkdirs();
            long done = 0;
            try (InputStream in = link.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buffer = new byte[65_536];
                long said = 0;
                for (int n; (n = in.read(buffer)) > 0; ) {
                    if (mine != current.get()) return "cancelled";
                    out.write(buffer, 0, n);
                    done += n;
                    if (total > 0 && System.currentTimeMillis() - said > 300) {
                        said = System.currentTimeMillis();
                        JSObject progress = new JSObject();
                        progress.put("done", (double) done / total);
                        notifyListeners("progress", progress);
                    }
                }
            }
            if (total > 0 && done != total) throw new IOException("Fichier incomplet");
            if (!part.renameTo(file)) throw new IOException("Fichier non rangé");
            return null;
        } finally {
            part.delete();
            link.disconnect();
        }
    }

    private void show(PluginCall call, File file) {
        // Appli réduite : Android refuserait l'ouverture. Le livre est là, un appui l'ouvrira.
        if (!getBridge().getApp().isActive()) {
            call.reject("Prêt", "ready");
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        List<String> types = new ArrayList<>();
        try {
            types = call.getArray("types", new JSArray()).toList();
        } catch (JSONException e) {
            // Liste illisible : « aucune appli » plus bas.
        }
        for (String type : types) {
            try {
                getActivity()
                    .startActivity(
                        new Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    );
                call.resolve();
                return;
            } catch (ActivityNotFoundException | SecurityException e) {
                // Type inconnu des applis installées : le suivant.
            }
        }
        call.reject("Aucune appli", "noApp");
    }

    private static void delete(File file) {
        File[] inside = file.listFiles();
        if (inside != null) for (File f : inside) delete(f);
        file.delete();
    }

    private static boolean isWeb(String url) {
        return url != null && (url.startsWith("http://") || url.startsWith("https://"));
    }
}
