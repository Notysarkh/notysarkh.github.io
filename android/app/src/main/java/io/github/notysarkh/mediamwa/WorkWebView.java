package io.github.notysarkh.mediamwa;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/**
 * La page de l'appli (res/layout/capacitor_bridge_layout_main.xml). Android freine puis gèle une page cachée (vérifié le
 * 22/12/2026 : une minute entre deux étapes, puis plus rien), même avec une notification permanente. Pendant une
 * recherche, on ne lui dit donc pas que l'appli est réduite. Rien n'est dessiné pour autant : la fenêtre n'existe plus.
 */
public class WorkWebView extends CapacitorWebView {

    private boolean working = false;
    private int visibility = View.VISIBLE;

    public WorkWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    void setWorking(boolean value) {
        if (working == value) return;
        working = value;
        if (visibility != View.VISIBLE) super.onWindowVisibilityChanged(working ? View.VISIBLE : visibility);
    }

    @Override
    protected void onWindowVisibilityChanged(int value) {
        visibility = value;
        super.onWindowVisibilityChanged(working ? View.VISIBLE : value);
    }
}
