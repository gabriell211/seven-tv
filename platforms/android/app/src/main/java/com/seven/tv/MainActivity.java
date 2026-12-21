package com.seven.tv;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ImageView;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private WebView web;
    private Uri origin;
    private boolean television;
    private boolean error;
    private boolean allowed(Uri uri) {
        return uri != null && "https".equals(uri.getScheme())
            && origin != null && origin.getHost().equals(uri.getHost())
            && uri.getUserInfo() == null && uri.getPort() == -1;
    }
    private boolean checkout(Uri uri) {
        String host = uri.getHost();
        return "https".equals(uri.getScheme()) && uri.getUserInfo() == null && uri.getPort() == -1
            && ("checkout.infinitepay.io".equals(host) || "checkout.infinitepay.com.br".equals(host));
    }
    private boolean subscriptionContact(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && "wa.me".equals(uri.getHost())
            && uri.getUserInfo() == null && uri.getPort() == -1 && "/5548984339063".equals(uri.getPath())
            && uri.getFragment() == null;
    }
    private boolean navigate(Uri uri, boolean mainFrame) {
        if (allowed(uri)) return false;
        if (mainFrame && !television && (subscriptionContact(uri) || checkout(uri) || ("https".equals(uri.getScheme()) && "seven-tv-two.vercel.app".equals(uri.getHost()) && uri.getUserInfo() == null && uri.getPort() == -1 && "/assinar.html".equals(uri.getPath()) && uri.getQuery() == null && uri.getFragment() == null))) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
            catch (android.content.ActivityNotFoundException ex) { showError("Abra a assinatura pelo QR Code em outro dispositivo."); }
        }
        return true;
    }
    private void disposeWeb() {
        if (web != null) {
            web.stopLoading();
            if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
    }
    private void showError(String message) { showError(message, false); }
    private void showError(String message, boolean network) {
        error = true;
        if (web != null) web.stopLoading();
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setPadding(32,32,32,32);
        layout.setBackgroundColor(Color.rgb(21,16,30));
        TextView title = new TextView(this);
        title.setText("Seven TV");
        title.setTextColor(Color.rgb(190,115,255));
        title.setTextSize(32);
        TextView detail = new TextView(this);
        detail.setText(message);
        detail.setTextColor(Color.WHITE);
        detail.setGravity(Gravity.CENTER);
        if (network) {
            ImageView artwork = new ImageView(this);
            artwork.setImageResource(R.drawable.error_network);
            artwork.setContentDescription("Rede indisponível. Verifique sua conexão e tente novamente.");
            artwork.setScaleType(ImageView.ScaleType.FIT_CENTER);
            layout.addView(artwork, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        } else {
            layout.addView(title);
            layout.addView(detail);
        }
        Button retry = new Button(this);
        retry.setText("Tentar novamente");
        retry.setEnabled(origin != null);
        retry.setOnClickListener(v -> open());
        layout.addView(retry);
        setContentView(layout);
        retry.requestFocus();
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        UiModeManager mode = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        television = mode != null && mode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
        if (BuildConfig.SITE_ORIGIN.isEmpty()) {
            showError("Endereço oficial ainda não configurado nesta versão.");
            return;
        }
        origin = Uri.parse(BuildConfig.SITE_ORIGIN);
        open();
    }
    private void open() {
        disposeWeb();
        error = false;
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUserAgentString(settings.getUserAgentString() + (television ? " SevenTV Android TV" : " SevenTV Android"));
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return navigate(request.getUrl(), request.isForMainFrame());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return navigate(Uri.parse(url), true);
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError sslError) {
                handler.cancel();
                showError("Não foi possível estabelecer uma conexão segura.");
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError failure) {
                if (request.isForMainFrame()) showError("Servidor indisponível. Verifique sua conexão.", true);
            }
        });
        setContentView(web);
        web.requestFocus();
        web.loadUrl(BuildConfig.SITE_ORIGIN + "/acesso.html");
    }
    @Override public void onBackPressed() {
        if (!error && web != null) {
            web.evaluateJavascript("(function(){return typeof window.SevenTVClosePlayer==='function' && window.SevenTVClosePlayer();})()", closed -> {
                if (!"true".equals(closed)) {
                    if (web != null && web.canGoBack()) web.goBack(); else finish();
                }
            });
        } else finish();
    }
    @Override protected void onPause() { if(web!=null) web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if(web!=null) web.onResume(); }
    @Override protected void onDestroy() { disposeWeb(); super.onDestroy(); }
}
