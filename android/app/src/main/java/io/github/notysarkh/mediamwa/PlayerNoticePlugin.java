package io.github.notysarkh.mediamwa;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lecture chez soi (02/01/2027) : la page dit quelle lecture suivre (services/nowPlaying.ts), PlayerNotice fait le reste. */
@CapacitorPlugin(name = "PlayerNotice")
public class PlayerNoticePlugin extends Plugin {

    @PluginMethod
    public void follow(PluginCall call) {
        PlayerNotice.follow(
            getContext(),
            call.getString("url", ""),
            call.getString("authorization", ""),
            call.getString("user", ""),
            call.getString("player", ""),
            call.getObject("labels", new JSObject()).toString()
        );
        call.resolve();
    }

    @PluginMethod
    public void refresh(PluginCall call) {
        PlayerNotice.refresh(getContext());
        call.resolve();
    }

    @PluginMethod
    public void forget(PluginCall call) {
        PlayerNotice.forget(getContext());
        call.resolve();
    }
}
