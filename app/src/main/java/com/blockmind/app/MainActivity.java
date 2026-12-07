package com.blockmind.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Anfitrião WebView da app Block Mind.
 * O jogo (index.html / styles.css / game.js) vive em src/main/assets e é
 * carregado localmente. A verificação de atualizações é feita aqui, porque a
 * página vive em file:///android_asset e não pode consultar a rede com CORS.
 */
public class MainActivity extends Activity {

    /**
     * Endereço do manifesto de versões, por exemplo:
     * https://raw.githubusercontent.com/utilizador/repo/main/version.json
     *
     * Formato esperado:
     * {"versionCode": 2, "versionName": "1.1", "apkUrl": "https://.../BlockMind-1.1.apk"}
     *
     * Vazio = verificação de atualizações desligada.
     */
    private static final String UPDATE_MANIFEST_URL =
            "https://raw.githubusercontent.com/rodrigogoncalvespereira2026-dev/BlockMind/main/version.json";

    private static final int UPDATE_TIMEOUT_MS = 8000;

    private WebView webView;
    private boolean updateCheckRunning = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new UpdateBridge(), "UpdateBridge");

        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }

    /** Código de versão da app instalada (o mesmo de build.gradle.kts). */
    private int installedVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return (int) info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception err) {
            return 0;
        }
    }

    /** Nome da versão instalada, para mostrar ao utilizador. */
    private String installedVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName == null ? "" : info.versionName;
        } catch (Exception err) {
            return "";
        }
    }

    /** Lê e devolve o manifesto de versões, ou null se não for possível. */
    private JSONObject fetchManifest(String address) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(address).openConnection();
            connection.setConnectTimeout(UPDATE_TIMEOUT_MS);
            connection.setReadTimeout(UPDATE_TIMEOUT_MS);
            connection.setRequestMethod("GET");
            connection.setUseCaches(false);
            connection.setRequestProperty("Cache-Control", "no-cache");
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return null;

            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(connection.getInputStream(), "UTF-8"));
            StringBuilder body = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) body.append(line);
            reader.close();

            return new JSONObject(body.toString());
        } catch (Exception err) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void notifyUpdateAvailable(final String versionName, final String apkUrl) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView == null) return;
                String script = "window.onUpdateAvailable("
                        + JSONObject.quote(versionName == null ? "" : versionName) + ","
                        + JSONObject.quote(apkUrl) + ");";
                webView.evaluateJavascript(script, null);
            }
        });
    }

    /**
     * Diz ao jogo como correu a verificação, para ele poder mostrar o estado
     * ("já tens a versão mais recente", "sem ligação", ...) na linha de
     * Atualizações das definições.
     */
    private void notifyUpdateResult(final String status, final String versionName) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView == null) return;
                String script = "window.onUpdateResult("
                        + JSONObject.quote(status) + ","
                        + JSONObject.quote(versionName == null ? "" : versionName) + ");";
                webView.evaluateJavascript(script, null);
            }
        });
    }

    /** Interface exposta ao jogo como window.UpdateBridge. */
    private class UpdateBridge {

        @JavascriptInterface
        public int versionCode() {
            return installedVersionCode();
        }

        @JavascriptInterface
        public void check() {
            if (UPDATE_MANIFEST_URL.isEmpty()) {
                notifyUpdateResult("desligado", "");
                return;
            }
            synchronized (this) {
                if (updateCheckRunning) return;
                updateCheckRunning = true;
            }

            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        JSONObject manifest = fetchManifest(UPDATE_MANIFEST_URL);
                        if (manifest == null) {
                            notifyUpdateResult("erro", "");
                            return;
                        }
                        if (manifest.optInt("versionCode", 0) <= installedVersionCode()) {
                            notifyUpdateResult("atualizado", installedVersionName());
                            return;
                        }

                        String apkUrl = manifest.optString("apkUrl", "");
                        if (apkUrl.isEmpty()) {
                            notifyUpdateResult("erro", "");
                            return;
                        }

                        notifyUpdateAvailable(manifest.optString("versionName", ""), apkUrl);
                    } finally {
                        synchronized (UpdateBridge.this) {
                            updateCheckRunning = false;
                        }
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void install(final String apkUrl) {
            if (apkUrl == null || apkUrl.isEmpty()) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception err) {
                        /* sem app capaz de abrir o link */
                    }
                }
            });
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
