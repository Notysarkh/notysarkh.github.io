package io.github.notysarkh.mediamwa;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;

/**
 * Le « service de premier plan » d'Android : tant que sa notification est là, l'appli réduite n'est ni gelée ni fermée.
 * Il ne cherche rien lui-même : la recherche tourne dans la page, comme d'habitude (services/backgroundWork.ts).
 * Tout se passe sur le fil principal, d'où les champs statiques sans verrou.
 */
public class BackgroundWorkService extends Service {

    static class Notice {

        String title;
        String text;
        int done;
        int total;
        String stopLabel;
        String channel;
    }

    /** Ce que la notification doit montrer ; null : plus rien à faire, le service s'arrête. */
    static Notice wanted;
    /** Service démarré (ou en train de démarrer). */
    static boolean running = false;

    static void setRunning(boolean value) {
        running = value;
        BackgroundWorkPlugin.workChanged(value);
    }

    private static BackgroundWorkService instance;

    private static final String CHANNEL = "recherches";
    private static final String ACTION_STOP = "io.github.notysarkh.mediamwa.STOP_WORK";
    private static final int ID = 2212;

    private PowerManager.WakeLock wakeLock;

    static void refresh(Context context) {
        if (instance == null || wanted == null) return;
        // Notification balayée (possible depuis Android 13) : on ne la remet pas à chaque fiche.
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification n : manager.getActiveNotifications()) {
            if (n.getId() == ID) {
                repost(context);
                return;
            }
        }
    }

    static void repost(Context context) {
        if (instance == null || wanted == null) return;
        context.getSystemService(NotificationManager.class).notify(ID, build(context, wanted));
    }

    /** Recherche finie. Un service à peine demandé doit d'abord se montrer (règle d'Android) : il s'arrêtera alors tout seul. */
    static void end() {
        wanted = null;
        if (instance != null) instance.finish();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            BackgroundWorkPlugin.stopAsked();
            // Service relancé par un vieux bouton alors que rien ne tourne.
            if (!running) stopSelf();
            return START_NOT_STICKY;
        }
        Notice notice = wanted != null ? wanted : emptyNotice();
        try {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0;
            ServiceCompat.startForeground(this, ID, build(this, notice), type);
        } catch (IllegalStateException | SecurityException e) {
            // Limite de temps d'Android déjà atteinte : la recherche continue à l'écran seulement.
            finish();
            return START_NOT_STICKY;
        }
        if (wanted == null) {
            finish();
            return START_NOT_STICKY;
        }
        // (le service précédent, en train de se fermer, a pu remettre ce témoin à faux)
        setRunning(true);
        if (wakeLock == null) {
            // Écran éteint : le processeur reste éveillé, au plus le temps qu'Android accorde.
            wakeLock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mediamwa:recherche");
            wakeLock.acquire(6 * 60 * 60 * 1000L);
        }
        return START_NOT_STICKY;
    }

    /** Android 15 et plus : 6 h écoulées. Il faut s'arrêter en quelques secondes, sinon Android ferme l'appli. */
    @Override
    public void onTimeout(int startId, int fgsType) {
        finish();
    }

    private void finish() {
        setRunning(false);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
        if (instance == this) {
            instance = null;
            setRunning(false);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static Notice emptyNotice() {
        Notice n = new Notice();
        n.title = "";
        n.text = "";
        n.stopLabel = "";
        n.channel = "";
        return n;
    }

    private static Notification build(Context context, Notice n) {
        // Importance basse : ni son, ni vibration. Recréer la catégorie met seulement son nom à jour.
        String name = n.channel.isEmpty() ? context.getString(R.string.app_name) : n.channel;
        NotificationManagerCompat.from(context).createNotificationChannel(
            new NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW).setName(name).setShowBadge(false).build()
        );
        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        Intent stop = new Intent(context, BackgroundWorkService.class).setAction(ACTION_STOP);
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(context.getColor(R.color.colorPrimary))
            .setContentTitle(n.title)
            .setProgress(n.total, Math.min(n.done, n.total), n.total == 0)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, flags))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        if (!n.text.isEmpty()) builder.setContentText(n.text);
        if (!n.stopLabel.isEmpty()) builder.addAction(0, n.stopLabel, PendingIntent.getService(context, 1, stop, flags));
        return builder.build();
    }
}
