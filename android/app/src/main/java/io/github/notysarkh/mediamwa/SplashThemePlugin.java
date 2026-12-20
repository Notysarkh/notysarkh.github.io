package io.github.notysarkh.mediamwa;

import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Écran de démarrage aux couleurs du mode choisi dans l'appli (20/12/2026).
 * Android 13 et plus garde le style donné ici pour les prochains démarrages.
 * Avant Android 13, impossible : l'écran de démarrage suit le mode clair ou sombre du téléphone.
 */
@CapacitorPlugin(name = "SplashTheme")
public class SplashThemePlugin extends Plugin {

    /** mode : « clair », « sombre » ou « auto » (comme le téléphone). */
    @PluginMethod
    public void set(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            call.resolve();
            return;
        }
        String mode = call.getString("mode", "auto");
        final int theme;
        if ("clair".equals(mode)) theme = R.style.AppTheme_NoActionBarLaunch_Light;
        else if ("sombre".equals(mode)) theme = R.style.AppTheme_NoActionBarLaunch_Dark;
        else theme = R.style.AppTheme_NoActionBarLaunch;
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().getSplashScreen().setSplashScreenTheme(theme);
            } catch (RuntimeException e) {
                // Rien de grave : l'écran de démarrage suivra le téléphone.
            }
            call.resolve();
        });
    }
}
