package dev.tokenscope;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity implements HubBridge.Host {
    private static final String ORIGIN = "https://app.tokenscope.invalid";
    private static final String ENTRY = ORIGIN + "/index.html";
    private static final int BACKGROUND = 0xff0b0e14;
    private WebView dashboard;
    private HubBridge bridge;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets space = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(space.left, space.top, space.right, space.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT < 35) {
            int bar = Build.VERSION.SDK_INT >= 30 ? Color.TRANSPARENT : BACKGROUND;
            getWindow().setStatusBarColor(bar);
            getWindow().setNavigationBarColor(bar);
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
            setRecentsScreenshotEnabled(false);
        }

        WebView.setWebContentsDebuggingEnabled(false);
        dashboard = new WebView(this);
        dashboard.setBackgroundColor(BACKGROUND);
        dashboard.setSaveEnabled(false);
        dashboard.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        dashboard.setVerticalScrollBarEnabled(false);
        dashboard.setHorizontalScrollBarEnabled(false);
        dashboard.setOverScrollMode(View.OVER_SCROLL_NEVER);
        CookieManager.getInstance().setAcceptCookie(false);
        WebSettings web = dashboard.getSettings();
        web.setJavaScriptEnabled(true);
        web.setJavaScriptCanOpenWindowsAutomatically(false);
        web.setSupportMultipleWindows(false);
        web.setAllowFileAccess(false);
        web.setAllowFileAccessFromFileURLs(false);
        web.setAllowUniversalAccessFromFileURLs(false);
        web.setAllowContentAccess(false);
        web.setGeolocationEnabled(false);
        web.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setCacheMode(WebSettings.LOAD_NO_CACHE);
        dashboard.setWebViewClient(new LocalOnly());
        dashboard.setWebChromeClient(new WebChromeClient());
        bridge = new HubBridge(getApplicationContext(), this);
        dashboard.addJavascriptInterface(bridge, "Native");
        root.addView(dashboard, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        setContentView(root);
        dashboard.loadUrl(ENTRY);
    }

    @Override
    public void evaluate(String script) {
        runOnUiThread(() -> {
            if (dashboard != null && !isFinishing() && ENTRY.equals(dashboard.getUrl())) {
                dashboard.evaluateJavascript(script, null);
            }
        });
    }

    @Override
    public void exit() {
        runOnUiThread(this::finish);
    }

    private void handleBack() {
        if (dashboard == null) {
            finish();
            return;
        }
        dashboard.evaluateJavascript(
                "(()=>{if(typeof window.appBack!=='function')return false;window.appBack();return true})()",
                result -> { if (!"true".equals(result)) finish(); });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    @Override
    protected void onDestroy() {
        if (bridge != null) bridge.close();
        if (dashboard != null) {
            dashboard.removeJavascriptInterface("Native");
            if (dashboard.getParent() instanceof FrameLayout) {
                ((FrameLayout) dashboard.getParent()).removeView(dashboard);
            }
            dashboard.destroy();
            dashboard = null;
        }
        super.onDestroy();
    }

    /** Every request is answered locally. Never return null and fall through to the network. */
    private final class LocalOnly extends WebViewClient {
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != dashboard) return true;
            if (bridge != null) bridge.close();
            dashboard = null;
            if (view.getParent() instanceof FrameLayout) {
                ((FrameLayout) view.getParent()).removeView(view);
            }
            view.destroy();
            if (!isFinishing() && !isDestroyed()) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Dashboard stopped")
                        .setMessage("Try reopening the dashboard. If this continues, update Android System WebView.")
                        .setPositiveButton("Reopen", (dialog, which) -> recreate())
                        .setNegativeButton("Close", (dialog, which) -> finish())
                        .setOnCancelListener(dialog -> finish())
                        .show();
            }
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getEncodedPath();
            if (!"GET".equals(request.getMethod()) || path == null
                    || !uri.toString().equals(ORIGIN + path)
                    || !path.matches("/[A-Za-z0-9_/.-]+") || path.contains("..")
                    || path.contains("//") || request.isForMainFrame() != "/index.html".equals(path)) {
                return blocked();
            }
            String mime = mimeType(path);
            if (mime == null) return blocked();
            try {
                InputStream stream = getAssets().open(path.substring(1));
                Map<String,String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; "
                        + "style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; "
                        + "connect-src 'none'; frame-src 'none'; frame-ancestors 'none'; "
                        + "form-action 'none'; base-uri 'none'; worker-src 'none'");
                String encoding = mime.startsWith("text/") ? "UTF-8" : null;
                return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
            } catch (IOException missing) {
                return blocked();
            }
        }

        private String mimeType(String path) {
            if ("/index.html".equals(path)) return "text/html";
            if (path.endsWith(".js")) return "text/javascript";
            if (path.endsWith(".css")) return "text/css";
            if (path.endsWith(".svg")) return "image/svg+xml";
            if (path.endsWith(".png")) return "image/png";
            if (path.endsWith(".webp")) return "image/webp";
            if (path.endsWith(".ttf")) return "font/ttf";
            if (path.endsWith(".woff2")) return "font/woff2";
            return null;
        }

        private WebResourceResponse blocked() {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }
}
