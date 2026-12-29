package io.github.notysarkh.mediamwa;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;

/**
 * « Écouter / Regarder / Lire » : ouvre un service dans son appli si elle est installée (28/12/2026).
 * 1. l'appli reçoit l'adresse ; 2. elle ne la reconnaît pas : elle s'ouvre, et le titre est copié ;
 * 3. pas d'appli : l'adresse du site, au choix du téléphone.
 * Les applis visées sont déclarées dans AndroidManifest.xml (queries).
 */
@CapacitorPlugin(name = "OpenService")
public class OpenServicePlugin extends Plugin {

    /** appUrl : vide pour ouvrir l'appli sans adresse. url : le site. packages : l'appli. text : titre à copier. */
    @PluginMethod
    public void open(PluginCall call) {
        String appUrl = call.getString("appUrl", "");
        String url = call.getString("url", "");
        String text = call.getString("text", "");
        List<String> packages = new ArrayList<>();
        try {
            packages = call.getArray("packages", new JSArray()).toList();
        } catch (JSONException e) {
            // Liste illisible : l'adresse du site suffira.
        }
        if (!isWeb(url) || (!appUrl.isEmpty() && !isWeb(appUrl))) {
            call.reject("Adresse refusée");
            return;
        }
        if (!appUrl.isEmpty()) {
            for (String name : packages) {
                if (start(new Intent(Intent.ACTION_VIEW, Uri.parse(appUrl)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(name))) {
                    done(call, "link");
                    return;
                }
            }
        }
        for (String name : packages) {
            Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(name);
            if (launch == null) continue;
            // Avant l'ouverture : une appli à l'arrière-plan n'a plus le droit de copier.
            copy(text);
            if (start(launch)) {
                done(call, "app");
                return;
            }
        }
        if (appUrl.isEmpty()) copy(text);
        if (start(new Intent(Intent.ACTION_VIEW, Uri.parse(url)))) done(call, "web");
        else call.reject("Aucune appli pour ouvrir cette adresse");
    }

    private static boolean isWeb(String url) {
        return url != null && url.startsWith("https://");
    }

    private boolean start(Intent intent) {
        try {
            getActivity().startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    private void copy(String text) {
        ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
        if (clipboard != null && text != null && !text.isEmpty()) clipboard.setPrimaryClip(ClipData.newPlainText("MediaMwa", text));
    }

    private static void done(PluginCall call, String how) {
        JSObject result = new JSObject();
        result.put("how", how);
        call.resolve(result);
    }
}
