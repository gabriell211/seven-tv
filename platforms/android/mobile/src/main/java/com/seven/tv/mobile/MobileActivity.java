package com.seven.tv.mobile;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

public final class MobileActivity extends Activity {
    private static final String SITE = BuildConfig.SITE;
    private static final String ROOT = SITE + "/mobile/";
    private static final String ENTRY = ROOT + "index.html";
    private static final Pattern SESSION = Pattern.compile("(?:^|;\\s*)(__Host-seven_tv_provider=[a-f0-9]{64})(?:;|$)");
    private FrameLayout root, layer;
    private WebView web;
    private Cinema cinema;
    private boolean resumed;
    private WindowInsetsControllerCompat bars;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        root = new FrameLayout(this);
        setContentView(root);
        bars = WindowCompat.getInsetsController(getWindow(), root);
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            int mask = WindowInsetsCompat.Type.displayCutout();
            if (layer == null) mask |= WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime();
            Insets safe = insets.getInsets(mask);
            v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        initWeb();
    }

    private void showWebViewUpdate() {
        TextView message = new TextView(this);
        message.setText(R.string.update_webview);
        message.setTextColor(Color.WHITE);
        message.setGravity(android.view.Gravity.CENTER);
        message.setPadding(48, 48, 48, 48);
        root.addView(message);
    }

    // Only packaged scripts execute. CSP rejects inline code, frames and cross-origin requests.
    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    private static void enableCatalog(WebSettings settings) {
        settings.setJavaScriptEnabled(true);
    }

    private void initWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(9,8,17));
        WebSettings settings = web.getSettings();
        enableCatalog(settings);
        settings.setDomStorageEnabled(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " SevenTV Android Mobile");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "SevenNative", Collections.singleton(SITE),
                (view, message, origin, mainFrame, reply) -> {
                    if (!mainFrame || !ENTRY.equals(view.getUrl()) ||
                            message.getType() != androidx.webkit.WebMessageCompat.TYPE_STRING) return;
                    command(message.getData());
                });
        } else {
            web.destroy();
            web = null;
            showWebViewUpdate();
            return;
        }
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                root.removeView(view);
                web = null;
                if (cinema != null) cinema.finish("close");
                view.destroy();
                recreate();
                return true;
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (!request.isForMainFrame() && (url.startsWith(SITE + "/api/provider/")
                        || url.equals(SITE + "/api/auth/readiness"))) return null;
                if (url.startsWith(ROOT) && request.getMethod().equals("GET")) {
                    String name = url.substring(ROOT.length());
                    if (name.matches("[a-z0-9-]+\\.(js|css|svg)") || name.matches("error-(network|channel|movie|episode)\\.jpg") || name.equals("index.html")) {
                        String mime = name.endsWith(".js") ? "application/javascript"
                            : name.endsWith(".css") ? "text/css"
                            : name.endsWith(".svg") ? "image/svg+xml"
                            : name.endsWith(".jpg") ? "image/jpeg" : "text/html";
                        try {
                            return new WebResourceResponse(mime, "UTF-8", 200, "OK",
                                Collections.singletonMap("Cache-Control", "no-store"), getAssets().open(name));
                        } catch (IOException ignored) { /* Fail closed if a bundled file is missing. */ }
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        root.addView(web);
        web.loadUrl(ENTRY);
    }

    private void command(String raw) {
        if (raw == null || raw.length() > 4096 || cinema != null) return;
        int token = 0;
        try {
            JSONObject cmd = new JSONObject(raw);
            switch (cmd.getString("op")) {
                case "subscribe":
                    try { startActivity(new Intent(Intent.ACTION_VIEW,
                        Uri.parse("https://seven-tv-two.vercel.app/assinar.html")).addCategory(Intent.CATEGORY_BROWSABLE)); }
                    catch (android.content.ActivityNotFoundException e) {
                        Toast.makeText(this, R.string.plans_unavailable, Toast.LENGTH_LONG).show();
                    }
                    return;
                case "flush":
                    CookieManager.getInstance().flush();
                    return;
                case "clear":
                    CookieManager.getInstance().removeAllCookies(done -> {
                        CookieManager.getInstance().flush();
                        if (web != null) web.reload();
                    });
                    return;
                case "play":
                    token = cmd.getInt("token");
                    if (token <= 0) return;
                    String cookies = CookieManager.getInstance().getCookie(SITE + "/api/provider/me");
                    Matcher match = SESSION.matcher(cookies == null ? "" : cookies);
                    if (!match.find()) throw new IllegalArgumentException();
                    long start = (long)(cmd.optDouble("resumeAt", 0) * 1000);
                    if (start < 0 || start > 172800000) throw new IllegalArgumentException();
                    layer = (FrameLayout)getLayoutInflater().inflate(R.layout.cinema, root, false);
                    cinema = new Cinema(this, layer, token, cmd.getString("url"), cmd.getString("title"),
                        start, cmd.optBoolean("live"), cmd.optBoolean("hasNext"), match.group(1), this::event);
                    root.addView(layer);
                    web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                    getWindow().getDecorView().setBackgroundColor(Color.BLACK);
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    bars.hide(WindowInsetsCompat.Type.systemBars());
                    ViewCompat.requestApplyInsets(root);
                    if (resumed) cinema.play();
                    else cinema.finish("close");
                    return;
                default: return;
            }
        } catch (JSONException | IllegalArgumentException e) {
            if (token > 0) event(token, "error", 0, 0);
        }
    }

    private void event(int token, String type, long position, long duration) {
        if (!type.equals("progress")) {
            cinema = null;
            if (layer != null) root.removeView(layer);
            layer = null;
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            getWindow().getDecorView().setBackgroundColor(Color.rgb(9,8,17));
            bars.show(WindowInsetsCompat.Type.systemBars());
            ViewCompat.requestApplyInsets(root);
            if (web != null) web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        }
        if (web != null) web.evaluateJavascript(String.format(Locale.ROOT,
            "window.SevenPlayer.event(%d,'%s',%d/1000,%d/1000)", token, type, position, duration), null);
    }

    @Override public void onBackPressed() {
        if (cinema != null) cinema.finish("close");
        else if (web != null) web.evaluateJavascript("window.SevenBack && window.SevenBack()", handled -> {
            if (!"true".equals(handled) && cinema == null) finish();
        });
        else finish();
    }
    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (web != null) web.onResume();
    }
    @Override protected void onPause() {
        resumed = false;
        if (cinema != null) cinema.pause();
        if (web != null) web.onPause();
        super.onPause();
    }
    @Override protected void onDestroy() {
        if (cinema != null) cinema.finish("close");
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
