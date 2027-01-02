package io.github.notysarkh.mediamwa;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Petit module maison : reçoit les fichiers envoyés par « Partager > MediaMwa ».
        registerPlugin(IncomingFilePlugin.class);
        // Sauvegarde automatique dans un fichier choisi une fois (Google Drive…).
        registerPlugin(BackupFilePlugin.class);
        // Écran de démarrage clair ou sombre selon le choix fait dans l'appli (Android 13 et plus).
        registerPlugin(SplashThemePlugin.class);
        // Recherches longues quand l'appli est réduite : notification permanente avec l'avancement.
        registerPlugin(BackgroundWorkPlugin.class);
        // « Écouter / Regarder / Lire » : l'appli du service d'abord.
        registerPlugin(OpenServicePlugin.class);
        // Lecture chez soi : la télé se commande depuis une notification.
        registerPlugin(PlayerNoticePlugin.class);
        // Film ou livre du serveur de la maison, ouvert dans une appli du téléphone.
        registerPlugin(OpenMediaPlugin.class);
        super.onCreate(savedInstanceState);
        keepPhoneUpright(getResources().getConfiguration());
        IncomingFilePlugin.keep(this, getIntent());
    }

    /** Pliant ouvert ou fermé, appli mise en écran partagé ou remise en plein écran : on revoit le blocage. */
    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        keepPhoneUpright(config);
    }

    /**
     * Téléphone (petit côté de moins de 600 dp) : l'appli reste debout. Tablette et pliant ouvert : elle tourne.
     * Une photo prise téléphone couché est redressée par la page (src/lib/upright.ts).
     */
    private void keepPhoneUpright(Configuration config) {
        boolean phone = config.smallestScreenWidthDp < 600 && !isInMultiWindowMode();
        int wanted = phone ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        if (getRequestedOrientation() != wanted) setRequestedOrientation(wanted);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Appli déjà ouverte (par exemple : retour depuis Chrome pendant le transfert).
        if (IncomingFilePlugin.keep(this, intent)) {
            setIntent(new Intent(Intent.ACTION_MAIN));
            if (getBridge() != null) {
                com.getcapacitor.PluginHandle handle = getBridge().getPlugin("IncomingFile");
                if (handle != null) ((IncomingFilePlugin) handle.getInstance()).announce();
            }
        }
    }
}
