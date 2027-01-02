package io.github.notysarkh.mediamwa;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Notification de la lecture lancée chez soi : pause, titre suivant, arrêt, sur l'écran verrouillé aussi.
 * La télé lit toute seule, le téléphone n'a rien à garder en marche : pas de service de premier plan (ni déclaration
 * à Google Play, ni batterie). Un bouton réveille l'appli, même fermée, et c'est ici qu'on parle à Jellyfin.
 * L'état se relit après chaque bouton, à la fin prévue du film, et toutes les 5 minutes environ quand le téléphone est éveillé.
 */
public class PlayerNotice extends BroadcastReceiver {

    private static final String TAG = "PlayerNotice";
    private static final String CHANNEL = "lecture";
    private static final int ID = 201;
    private static final String PREFS = "lecture";
    private static final String PACKAGE = "io.github.notysarkh.mediamwa.";
    private static final String CHECK = PACKAGE + "PLAYER_CHECK";
    private static final String PAUSE = PACKAGE + "PLAYER_PAUSE";
    private static final String RESUME = PACKAGE + "PLAYER_RESUME";
    private static final String NEXT = PACKAGE + "PLAYER_NEXT";
    private static final String STOP = PACKAGE + "PLAYER_STOP";
    private static final String SWIPED = PACKAGE + "PLAYER_SWIPED";

    /** Android laisse une dizaine de secondes à un bouton : deux demandes et une attente doivent y tenir. */
    private static final int TIMEOUT = 3000;
    private static final long REGULAR = 5 * 60_000;
    /** Une télé met un moment à commencer. */
    private static final long STARTING = 90_000;
    private static final int MAX_IMAGE = 2_000_000;

    /** Une demande à la fois, dans l'ordre des appuis. */
    private static final ExecutorService QUEUE = Executors.newSingleThreadExecutor();

    /** Dernière image, pour ne pas la redemander à chaque pause. */
    private static String pictureId;
    private static Bitmap picture;

    /** Le serveur a répondu non (et pas : il ne répond pas). */
    private static class Refused extends IOException {

        final int status;

        Refused(int status) {
            super("HTTP " + status);
            this.status = status;
        }
    }

    private enum State {
        PLAYING,
        EMPTY,
        LOST,
    }

    // --- Appelé par la page ---

    static void follow(Context c, String url, String authorization, String user, String player, String labels) {
        Context context = c.getApplicationContext();
        QUEUE.execute(() -> {
            clear(context);
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !manager.areNotificationsEnabled()) return;
            prefs(context)
                .edit()
                .putString("url", url)
                .putString("authorization", authorization)
                .putString("user", user)
                .putString("player", player)
                .putString("labels", labels)
                .putLong("since", System.currentTimeMillis())
                .commit();
            waitStart(context, player, 8);
        });
    }

    static void refresh(Context c) {
        Context context = c.getApplicationContext();
        QUEUE.execute(() -> check(context));
    }

    static void forget(Context c) {
        Context context = c.getApplicationContext();
        QUEUE.execute(() -> clear(context));
    }

    /** Le téléphone est souvent posé aussitôt : on guette le début tant que l'appli n'est pas gelée, puis l'alarme prend la suite. */
    private static void waitStart(Context context, String player, int left) {
        if (!player.equals(prefs(context).getString("player", null))) return;
        if (check(context) == State.PLAYING || left == 0) return;
        pause(2000);
        QUEUE.execute(() -> waitStart(context, player, left - 1));
    }

    // --- Boutons et alarme ---

    @Override
    public void onReceive(Context c, Intent intent) {
        Context context = c.getApplicationContext();
        String action = intent.getAction() == null ? "" : intent.getAction();
        PendingResult result = goAsync();
        QUEUE.execute(() -> {
            try {
                act(context, action);
            } catch (RuntimeException e) {
                Log.w(TAG, "Bouton sans effet", e);
            } finally {
                result.finish();
            }
        });
    }

    private static void act(Context context, String action) {
        if (!prefs(context).contains("player")) return;
        switch (action) {
            // Balayée : elle ne revient qu'à la prochaine lecture lancée.
            case SWIPED -> clear(context);
            case CHECK -> check(context);
            case PAUSE -> send(context, "Pause");
            case RESUME -> send(context, "Unpause");
            case NEXT -> send(context, "NextTrack");
            case STOP -> send(context, "Stop");
            default -> Log.w(TAG, "Bouton inconnu");
        }
    }

    private static void send(Context context, String command) {
        SharedPreferences p = prefs(context);
        try {
            request(p, "POST", "/Sessions/" + encode(p.getString("player", "")) + "/Playing/" + command, 1000);
        } catch (Refused e) {
            // Lecteur parti, ou jeton oublié : la relecture tranche.
            Log.w(TAG, "Refusé : " + e.status);
        } catch (IOException e) {
            lost(context);
            return;
        }
        if ("Stop".equals(command)) {
            clear(context);
            return;
        }
        // Le lecteur met un instant à obéir, puis à le dire au serveur.
        pause(1000);
        check(context);
    }

    // --- État de la lecture ---

    private static State check(Context context) {
        SharedPreferences p = prefs(context);
        String player = p.getString("player", null);
        if (player == null) return State.EMPTY;
        try {
            String path = "/Sessions?controllableByUserId=" + encode(p.getString("user", ""));
            JSONObject session = find(new JSONArray(new String(request(p, "GET", path, MAX_IMAGE), StandardCharsets.UTF_8)), player);
            JSONObject item = session == null ? null : session.optJSONObject("NowPlayingItem");
            if (item == null) {
                boolean starting = !p.getBoolean("seen", false) && System.currentTimeMillis() - p.getLong("since", 0) < STARTING;
                // Entre deux épisodes, rien ne passe un instant : il faut deux « rien » pour conclure.
                if (starting || (session != null && !p.getBoolean("empty", false))) {
                    p.edit().putBoolean("empty", !starting).commit();
                    schedule(context, 15_000);
                } else clear(context);
                return State.EMPTY;
            }
            p.edit().putBoolean("seen", true).putBoolean("empty", false).putInt("failures", 0).commit();
            show(context, session, item);
            return State.PLAYING;
        } catch (Refused e) {
            if (e.status == 401 || e.status == 403) clear(context);
            else lost(context);
        } catch (IOException | JSONException e) {
            lost(context);
        }
        return State.LOST;
    }

    /** Serveur muet : on le dit, puis on abandonne au troisième essai (téléphone sorti de la maison). */
    private static void lost(Context context) {
        SharedPreferences p = prefs(context);
        int failures = p.getInt("failures", 0) + 1;
        if (failures >= 3) {
            clear(context);
            return;
        }
        p.edit().putInt("failures", failures).commit();
        if (p.getBoolean("seen", false)) post(context, p.getString("title", ""), label(p, "lost"), p.getBoolean("paused", false), picture);
        schedule(context, 60_000);
    }

    private static void show(Context context, JSONObject session, JSONObject item) {
        SharedPreferences p = prefs(context);
        JSONObject state = session.optJSONObject("PlayState");
        boolean paused = state != null && state.optBoolean("IsPaused");
        boolean audio = "Audio".equals(item.optString("MediaType")) || "Audio".equals(item.optString("Type"));
        String name = text(item, "Name");
        String series = text(item, "SeriesName");
        // Musique : l'album, qui reste juste quand le titre change sans nous.
        String title = audio && !text(item, "Album").isEmpty() ? text(item, "Album") : series.isEmpty() ? name : series + " · " + name;
        String device = text(session, "DeviceName");
        String line = paused ? device + " · " + label(p, "paused") : device;
        String image = audio ? text(item, "AlbumId") : text(item, "SeriesId");
        if (image.isEmpty()) image = text(item, "Id");
        p.edit().putString("title", title).putBoolean("paused", paused).putBoolean("audio", audio).commit();

        post(context, title, line, paused, image.equals(pictureId) ? picture : null);
        if (!image.equals(pictureId)) {
            pictureId = image;
            picture = download(p, image);
            if (picture != null) post(context, title, line, paused, picture);
        }
        long wait = REGULAR;
        long length = item.optLong("RunTimeTicks") / 10_000;
        if (!paused && !audio && length > 0) {
            long left = length - (state == null ? 0 : state.optLong("PositionTicks") / 10_000);
            wait = Math.min(REGULAR, Math.max(0, left) + 20_000);
        }
        schedule(context, wait);
    }

    /** L'image large du film ou de la série, faite pour passer derrière un texte ; à défaut, l'affiche ou la pochette. */
    private static Bitmap download(SharedPreferences p, String id) {
        for (String kind : new String[] { "Backdrop", "Primary" }) {
            try {
                byte[] data = request(p, "GET", "/Items/" + encode(id) + "/Images/" + kind + "?maxWidth=800&maxHeight=800&quality=80", MAX_IMAGE);
                BitmapFactory.Options options = new BitmapFactory.Options();
                // Deux fois moins lourd : Android limite la taille d'une notification.
                options.inPreferredConfig = Bitmap.Config.RGB_565;
                Bitmap image = BitmapFactory.decodeByteArray(data, 0, data.length, options);
                if (image != null) return image;
            } catch (Refused e) {
                // Pas d'image de cette sorte : la suivante.
            } catch (IOException e) {
                return null;
            }
        }
        return null;
    }

    /** Lecture finie : plus de notification, plus d'alarme, et le jeton ne reste pas ici. */
    private static void clear(Context context) {
        prefs(context).edit().clear().commit();
        context.getSystemService(AlarmManager.class).cancel(button(context, CHECK));
        context.getSystemService(NotificationManager.class).cancel(ID);
    }

    /** Alarme qui ne réveille pas le téléphone : en veille, elle attend qu'on le rallume. */
    private static void schedule(Context context, long delay) {
        context
            .getSystemService(AlarmManager.class)
            .set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + delay, button(context, CHECK));
    }

    // --- Affichage ---

    private static void post(Context context, String title, String line, boolean paused, Bitmap image) {
        SharedPreferences p = prefs(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // Sans son ni vibration, mais d'importance normale : les notifications discrètes peuvent être cachées sur l'écran verrouillé.
            NotificationChannel channel = new NotificationChannel(CHANNEL, label(p, "channel"), NotificationManager.IMPORTANCE_DEFAULT);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
            builder = new Notification.Builder(context, CHANNEL);
        } else builder = new Notification.Builder(context);

        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        builder
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(context.getColor(R.color.colorPrimary))
            .setContentTitle(title)
            .setContentText(line)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, flags))
            .setDeleteIntent(button(context, SWIPED))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setOnlyAlertOnce(true)
            .setShowWhen(false);
        boolean audio = p.getBoolean("audio", false);
        if (image != null) {
            // L'image en fond, le titre et les boutons par-dessus. Le système garde son en-tête : il n'y laisse rien dessiner.
            builder
                .setStyle(new Notification.DecoratedCustomViewStyle())
                .setCustomContentView(onImage(context, R.layout.player_notice_small, title, line, paused, audio, image))
                .setCustomBigContentView(onImage(context, R.layout.player_notice, title, line, paused, audio, image));
        } else {
            builder.addAction(
                paused
                    ? action(context, R.drawable.ic_player_play, label(p, "resume"), RESUME)
                    : action(context, R.drawable.ic_player_pause, label(p, "pause"), PAUSE)
            );
            if (audio) builder.addAction(action(context, R.drawable.ic_player_next, label(p, "next"), NEXT));
            builder.addAction(action(context, R.drawable.ic_player_stop, label(p, "stop"), STOP));
            Notification.MediaStyle style = new Notification.MediaStyle();
            builder.setStyle(audio ? style.setShowActionsInCompactView(0, 1, 2) : style.setShowActionsInCompactView(0, 1));
        }
        manager.notify(ID, builder.build());
    }

    private static RemoteViews onImage(Context context, int layout, String title, String line, boolean paused, boolean audio, Bitmap image) {
        SharedPreferences p = prefs(context);
        RemoteViews v = new RemoteViews(context.getPackageName(), layout);
        v.setImageViewBitmap(R.id.player_image, image);
        v.setTextViewText(R.id.player_title, title);
        v.setTextViewText(R.id.player_line, line);
        v.setImageViewResource(R.id.player_pause, paused ? R.drawable.ic_player_play : R.drawable.ic_player_pause);
        v.setContentDescription(R.id.player_pause, label(p, paused ? "resume" : "pause"));
        v.setOnClickPendingIntent(R.id.player_pause, button(context, paused ? RESUME : PAUSE));
        v.setViewVisibility(R.id.player_next, audio ? View.VISIBLE : View.GONE);
        v.setContentDescription(R.id.player_next, label(p, "next"));
        v.setOnClickPendingIntent(R.id.player_next, button(context, NEXT));
        v.setContentDescription(R.id.player_stop, label(p, "stop"));
        v.setOnClickPendingIntent(R.id.player_stop, button(context, STOP));
        return v;
    }

    private static Notification.Action action(Context context, int icon, String label, String name) {
        return new Notification.Action.Builder(Icon.createWithResource(context, icon), label, button(context, name)).build();
    }

    private static PendingIntent button(Context context, String name) {
        Intent intent = new Intent(context, PlayerNotice.class).setAction(name);
        // Un bouton passe avant le reste ; l'alarme attend son tour.
        if (!CHECK.equals(name)) intent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // --- Outils ---

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String label(SharedPreferences p, String key) {
        try {
            return new JSONObject(p.getString("labels", "{}")).optString(key);
        } catch (JSONException e) {
            return "";
        }
    }

    /** (optString rend « null » en toutes lettres pour une valeur nulle) */
    private static String text(JSONObject o, String key) {
        return o.isNull(key) ? "" : o.optString(key);
    }

    private static JSONObject find(JSONArray sessions, String player) {
        for (int i = 0; i < sessions.length(); i++) {
            JSONObject s = sessions.optJSONObject(i);
            if (s != null && player.equals(s.optString("Id"))) return s;
        }
        return null;
    }

    private static void pause(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static String encode(String s) throws IOException {
        return URLEncoder.encode(s, "UTF-8");
    }

    private static byte[] request(SharedPreferences p, String method, String path, int max) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(p.getString("url", "") + path).openConnection();
        try {
            http.setRequestMethod(method);
            http.setConnectTimeout(TIMEOUT);
            http.setReadTimeout(TIMEOUT);
            // Une redirection emmènerait le jeton ailleurs.
            http.setInstanceFollowRedirects(false);
            http.setRequestProperty("Authorization", p.getString("authorization", ""));
            http.setRequestProperty("Accept", "application/json, image/*");
            if ("POST".equals(method)) {
                http.setRequestProperty("Content-Type", "application/json");
                http.setDoOutput(true);
                http.getOutputStream().write("{}".getBytes(StandardCharsets.UTF_8));
            }
            int status = http.getResponseCode();
            if (status < 200 || status >= 300) throw new Refused(status);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = http.getInputStream()) {
                byte[] buffer = new byte[16_384];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    if (out.size() + n > max) throw new IOException("Réponse trop longue");
                    out.write(buffer, 0, n);
                }
            }
            return out.toByteArray();
        } finally {
            http.disconnect();
        }
    }
}
