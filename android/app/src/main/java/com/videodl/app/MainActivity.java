package com.videodl.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.Menu;
import android.view.MenuItem;
import android.webkit.URLUtil;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private WebView web;
    private SharedPreferences prefs;
    private String sharedUrl;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        try { init(); } catch (Throwable t) {
            android.widget.TextView tv = new android.widget.TextView(this);
            tv.setPadding(40, 80, 40, 40);
            tv.setText("حدث خطأ أثناء التشغيل:\n" + t);
            setContentView(tv);
        }
    }

    private void init() {
        prefs = getSharedPreferences("cfg", MODE_PRIVATE);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient());
        web.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface public boolean isApp() { return true; }
        }, "Android");

        web.setDownloadListener((url, ua, cd, mime, len) -> {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String name = URLUtil.guessFileName(url, cd, mime);
            r.setTitle(name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
            Toast.makeText(this, "بدأ التنزيل… سيظهر في الإشعارات ومجلد التنزيلات", Toast.LENGTH_LONG).show();
        });

        if (Build.VERSION.SDK_INT >= 23 && Build.VERSION.SDK_INT <= 28)
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 1);

        handleIntent(getIntent());
        load();
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        handleIntent(i);
        load();
    }

    private void handleIntent(Intent i) {
        sharedUrl = null;
        if (i != null && Intent.ACTION_SEND.equals(i.getAction())) {
            String t = i.getStringExtra(Intent.EXTRA_TEXT);
            if (t != null) {
                Matcher m = Pattern.compile("https?://\\S+").matcher(t);
                if (m.find()) sharedUrl = m.group();
            }
        }
    }

    private void load() {
        String server = prefs.getString("server", null);
        if (server == null) { askServer(); return; }
        String u = server;
        if (sharedUrl != null) u += "/?url=" + Uri.encode(sharedUrl);
        web.loadUrl(u);
    }

    private void askServer() {
        EditText et = new EditText(this);
        et.setHint("http://192.168.1.5:5000");
        et.setText(prefs.getString("server", ""));
        et.setSingleLine();
        new AlertDialog.Builder(this)
            .setTitle("عنوان الخادم")
            .setMessage("أدخل رابط الخادم الذي يشغّل التطبيق (app.py)")
            .setView(et)
            .setCancelable(prefs.contains("server"))
            .setPositiveButton("حفظ", (d, w) -> {
                String v = et.getText().toString().trim();
                if (v.isEmpty()) return;
                if (!v.startsWith("http")) v = "http://" + v;
                if (v.endsWith("/")) v = v.substring(0, v.length() - 1);
                prefs.edit().putString("server", v).apply();
                load();
            })
            .show();
    }

    @Override public boolean onCreateOptionsMenu(Menu m) { m.add(0, 1, 0, "تغيير الخادم"); return true; }
    @Override public boolean onOptionsItemSelected(MenuItem it) { if (it.getItemId() == 1) askServer(); return true; }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
}
