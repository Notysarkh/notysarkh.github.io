package io.github.notysarkh.mediamwa;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Petit module maison : reçoit les fichiers envoyés par « Partager > Mediamwa ».
        registerPlugin(IncomingFilePlugin.class);
        // Sauvegarde automatique dans un fichier choisi une fois (Google Drive…).
        registerPlugin(BackupFilePlugin.class);
        // Écran de démarrage clair ou sombre selon le choix fait dans l'appli (Android 13 et plus).
        registerPlugin(SplashThemePlugin.class);
        // Recherches longues quand l'appli est réduite : notification permanente avec l'avancement.
        registerPlugin(BackgroundWorkPlugin.class);
        // « Écouter / Regarder / Lire » : l'appli du service d'abord.
        registerPlugin(OpenServicePlugin.class);
        super.onCreate(savedInstanceState);
        IncomingFilePlugin.keep(this, getIntent());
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
