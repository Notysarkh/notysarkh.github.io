package io.github.notysarkh.mediamwa;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Recherches longues quand l'appli est réduite (22/12/2026) : la page envoie l'avancement, BackgroundWorkService
 * l'affiche dans une notification permanente, et Android laisse l'appli travailler tant qu'elle est là.
 * Android n'accepte de démarrer ce service que si l'appli est à l'écran : sinon, on attend le retour dans l'appli.
 */
@CapacitorPlugin(
    name = "BackgroundWork",
    permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
)
public class BackgroundWorkPlugin extends Plugin {

    /** La page affichée (une seule), pour lui transmettre « Arrêter ». */
    private static BackgroundWorkPlugin current;

    private boolean visible = false;

    @Override
    public void load() {
        current = this;
    }

    @PluginMethod
    public void show(PluginCall call) {
        BackgroundWorkService.Notice notice = new BackgroundWorkService.Notice();
        notice.title = call.getString("title", "");
        notice.text = call.getString("text", "");
        notice.done = call.getInt("done", 0);
        notice.total = call.getInt("total", 0);
        notice.stopLabel = call.getString("stopLabel", "");
        notice.channel = call.getString("channel", "");
        getBridge().executeOnMainThread(() -> {
            BackgroundWorkService.wanted = notice;
            if (BackgroundWorkService.running) BackgroundWorkService.refresh(getContext());
            else startIfPossible();
            call.resolve();
        });
    }

    @PluginMethod
    public void hide(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            BackgroundWorkService.end();
            call.resolve();
        });
    }

    /** Android 13 et plus : la notification a besoin d'un accord. Jamais redemandé après un refus (la recherche continue quand même). */
    @PluginMethod
    public void askNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("notifications") != PermissionState.PROMPT) {
            call.resolve();
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsAnswered");
    }

    @PermissionCallback
    private void notificationsAnswered(PluginCall call) {
        // Notification déjà lancée avant l'accord : on la montre maintenant.
        getBridge().executeOnMainThread(() -> {
            if (BackgroundWorkService.running) BackgroundWorkService.repost(getContext());
        });
        call.resolve();
    }

    private void startIfPossible() {
        if (!visible || BackgroundWorkService.wanted == null || BackgroundWorkService.running) return;
        Context context = getContext();
        try {
            ContextCompat.startForegroundService(context, new Intent(context, BackgroundWorkService.class));
            BackgroundWorkService.setRunning(true);
        } catch (IllegalStateException | SecurityException e) {
            // Refusé par Android : la recherche continue tant que l'appli est à l'écran, nouvel essai au prochain retour.
        }
    }

    /** Service démarré ou arrêté : la page ne ralentit pas tant qu'il tourne. */
    static void workChanged(boolean working) {
        if (current != null && current.getBridge().getWebView() instanceof WorkWebView) {
            ((WorkWebView) current.getBridge().getWebView()).setWorking(working);
        }
    }

    /** « Arrêter » touché dans la notification. */
    static void stopAsked() {
        if (current != null) current.notifyListeners("stop", new JSObject());
    }

    @Override
    protected void handleOnStart() {
        visible = true;
        startIfPossible();
    }

    @Override
    protected void handleOnStop() {
        visible = false;
    }

    /** Appli fermée : la page n'existe plus, la notification non plus (la recherche reprendra à la prochaine ouverture). */
    @Override
    protected void handleOnDestroy() {
        if (current != this) return;
        BackgroundWorkService.end();
        current = null;
    }
}
