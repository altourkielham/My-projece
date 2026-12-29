package app.buraq;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.util.Collections;
import java.util.Scanner;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** The web app of one role in its own Android app: first start asks for (or finds) the server, afterwards it opens directly. */
public class MainActivity extends Activity {
    private static final int PICK = 1, ASK_CAMERA = 2, ASK_PLACE = 3, ASK_ALERTS = 4, ASK_TRACK = 5;
    private FrameLayout root; private WebView web; private View cover; private String server;
    private ValueCallback<Uri[]> picker; private boolean cameraOnly, many; private GeolocationPermissions.Callback place; private String placeOrigin; private long crashed = -60_000; private boolean oldAccepted;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); root = new FrameLayout(this); root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL); setContentView(root);
        server = BuildConfig.SERVER.isEmpty() ? prefs().getString("server", "") : clean(BuildConfig.SERVER);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, ASK_ALERTS);
        if (server.isEmpty()) setup(""); else open(back(getIntent()));
    }
    /** Back from signing in with Google in the browser. The ticket is useless without the secret the page kept. */
    private String back(Intent i) { Uri u = i == null ? null : i.getData(); if (u == null || !getPackageName().equals(u.getScheme()) || !u.isHierarchical()) return BuildConfig.PATH; String t = u.getQueryParameter("ticket"); return t != null && t.matches("[A-Za-z0-9_-]{20,100}") ? BuildConfig.PATH + "login?ticket=" + t : BuildConfig.PATH; }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); String p = back(i); if (!server.isEmpty() && !p.equals(BuildConfig.PATH)) { if (web != null) web.loadUrl(server + p); else open(p); } }
    private SharedPreferences prefs() { return getSharedPreferences("buraq", MODE_PRIVATE); }

    // ---------- the server's address ----------
    /** 192.168.1.5 -> http://192.168.1.5:4000 ; example.com -> https://example.com . Unencrypted only inside the local network. */
    static String clean(String v) {
        v = latin(v).trim().replaceAll("\\s", ""); if (v.isEmpty()) return "";
        boolean http = v.toLowerCase().startsWith("http://"); String rest = v.replaceFirst("(?i)^https?://", "").replaceFirst("[/?#].*$", "").toLowerCase(); String host = rest.replaceFirst(":\\d+$", "");
        if (!host.matches("[a-z0-9.-]+")) return ""; boolean local = host.matches("(10|127)\\..*|192\\.168\\..*|172\\.(1[6-9]|2\\d|3[01])\\..*|localhost");
        if (!local) return "https://" + rest; boolean port = !rest.equals(host); return (v.toLowerCase().startsWith("https://") ? "https://" : "http://") + rest + (port || (!http && v.toLowerCase().startsWith("https://")) ? "" : ":4000");
    }
    static String latin(String v) { StringBuilder s = new StringBuilder(); for (char c : v.toCharArray()) s.append(c >= '٠' && c <= '٩' ? (char) ('0' + c - '٠') : c >= '۰' && c <= '۹' ? (char) ('0' + c - '۰') : c); return s.toString(); }
    static boolean alive(String base) {
        try { HttpURLConnection c = (HttpURLConnection) new URL(base + "/api/health").openConnection(); c.setConnectTimeout(5000); c.setReadTimeout(5000); try (InputStream in = c.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) { return s.hasNext() && s.next().contains("\"ok\":true"); } finally { c.disconnect(); } } catch (Exception e) { return false; }
    }
    /** Looks for the server on port 4000 of every address of this Wi-Fi network. */
    static String search() {
        AtomicReference<String> found = new AtomicReference<>(""); ExecutorService pool = Executors.newFixedThreadPool(48);
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) for (InetAddress a : Collections.list(n.getInetAddresses())) {
                if (!(a instanceof Inet4Address) || a.isLoopbackAddress() || !a.isSiteLocalAddress()) continue; String net = a.getHostAddress().replaceFirst("\\d+$", "");
                for (int i = 1; i < 255; i++) { String host = net + i; pool.execute(() -> { if (!found.get().isEmpty()) return; try (Socket s = new Socket()) { s.connect(new InetSocketAddress(host, 4000), 900); } catch (Exception e) { return; } String base = "http://" + host + ":4000"; if (alive(base)) found.compareAndSet("", base); }); }
            }
            pool.shutdown(); pool.awaitTermination(30, TimeUnit.SECONDS);
        } catch (Exception ignored) { } finally { pool.shutdownNow(); }
        return found.get();
    }

    // ---------- native screens ----------
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private TextView text(String t, int size, int color) { TextView v = new TextView(this); v.setText(t); v.setTextSize(size); v.setTextColor(color); v.setGravity(Gravity.CENTER); v.setPadding(0, dp(6), 0, dp(6)); return v; }
    private Button button(String t, boolean main) { Button v = new Button(this); v.setText(t); v.setTextSize(16); v.setAllCaps(false); v.setTextColor(Color.WHITE); GradientDrawable g = new GradientDrawable(); g.setCornerRadius(dp(14)); g.setColor(main ? 0xFFF26A1B : 0xFF2B1A12); v.setBackground(g); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(52)); p.topMargin = dp(10); v.setLayoutParams(p); return v; }
    private LinearLayout screen() {
        if (cover != null) root.removeView(cover); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER); l.setPadding(dp(28), dp(28), dp(28), dp(28)); l.setBackgroundColor(0xFF0B0805); l.setClickable(true);
        ImageView i = new ImageView(this); i.setImageResource(R.mipmap.ic_launcher); l.addView(i, new LinearLayout.LayoutParams(dp(92), dp(92))); l.addView(text(getString(R.string.app_name), 24, Color.WHITE)); cover = l; root.addView(l, new FrameLayout.LayoutParams(-1, -1)); return l;
    }
    private void setup(String note) {
        LinearLayout l = screen(); l.addView(text("شغّل الخادم على الحاسوب، وصِل الهاتف والحاسوب بشبكة Wi-Fi نفسها.", 15, 0xFFD9C9BC));
        TextView state = text(note, 14, 0xFFFFB27A); Button auto = button("ابحث عن الخادم", true), go = button("اتصال بهذا العنوان", false);
        EditText in = new EditText(this); in.setHint("أو اكتب العنوان: 192.168.1.5"); in.setHintTextColor(0xFF8C7A6E); in.setTextColor(Color.WHITE); in.setGravity(Gravity.CENTER); in.setSingleLine(true); in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); in.setText(prefs().getString("server", "").replaceFirst("^http://", "").replaceFirst(":4000$", ""));
        l.addView(auto); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(54)); p.topMargin = dp(22); l.addView(in, p); l.addView(go); l.addView(state);
        auto.setOnClickListener(v -> { auto.setEnabled(false); state.setText("أبحث في الشبكة…"); new Thread(() -> { String f = search(); runOnUiThread(() -> { auto.setEnabled(true); if (f.isEmpty()) state.setText("لم أجد الخادم. تأكد أن نافذة npm run demo مفتوحة على الحاسوب، وأن جدار الحماية يسمح لـ Node.js، ثم أعد البحث أو اكتب العنوان."); else use(f); }); }).start(); });
        go.setOnClickListener(v -> { String s = clean(in.getText().toString()); if (s.isEmpty()) { state.setText("العنوان غير صحيح."); return; } go.setEnabled(false); state.setText("أتصل…"); new Thread(() -> { boolean ok = alive(s); runOnUiThread(() -> { go.setEnabled(true); if (ok) use(s); else state.setText("لا يوجد خادم براق على " + s); }); }).start(); });
    }
    private void use(String s) { server = s; prefs().edit().putString("server", s).apply(); open(); }
    private void lost() {
        LinearLayout l = screen(); l.addView(text("تعذّر الوصول إلى الخادم. تأكد من الإنترنت أو من أن الحاسوب يعمل.", 15, 0xFFD9C9BC)); choices(l);
    }
    private void choices(LinearLayout l) {
        Button again = button("إعادة المحاولة", true); l.addView(again); again.setOnClickListener(v -> open());
        if (BuildConfig.SERVER.isEmpty()) { Button change = button("تغيير عنوان الخادم", false); l.addView(change); change.setOnClickListener(v -> setup("")); }
    }

    /** The pages are drawn by the phone's own WebView; one that was never updated draws them wrongly or not at all. */
    private void old() {
        LinearLayout l = screen(); l.addView(text("محرّك عرض الصفحات في هذا الهاتف قديم، وقد لا يعمل التطبيق كما يجب. حدّثه من متجر Play ثم افتح التطبيق من جديد.", 15, 0xFFD9C9BC)); Button up = button("تحديث المحرّك", true), on = button("متابعة رغم ذلك", false); l.addView(up); l.addView(on);
        String app = Build.VERSION.SDK_INT >= 26 && WebView.getCurrentWebViewPackage() != null ? WebView.getCurrentWebViewPackage().packageName : "com.google.android.webview";
        up.setOnClickListener(v -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + app))); } catch (ActivityNotFoundException e) { Toast.makeText(this, "متجر Play غير موجود على هذا الهاتف", Toast.LENGTH_LONG).show(); } }); on.setOnClickListener(v -> { oldAccepted = true; open(); });
    }
    static int engine(String agent) { java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/(\\d+)").matcher(agent); return m.find() ? Integer.parseInt(m.group(1)) : 999; }

    // ---------- the web app ----------
    @SuppressLint("SetJavaScriptEnabled")
    private void open() { open(BuildConfig.PATH); }
    @SuppressLint("SetJavaScriptEnabled")
    private void open(String path) {
        if (web != null) { root.removeView(web); web.destroy(); } web = new WebView(this); web.setBackgroundColor(0xFF0B0805); root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1)); LinearLayout l = screen(); TextView wait = text("لحظة…", 15, 0xFFD9C9BC); l.addView(wait);
        l.postDelayed(() -> { if (cover == l) { wait.setText("الاتصال بطيء، ما زلت أحاول…"); choices(l); } }, 20_000);
        WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false); s.setGeolocationEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(true); s.setTextZoom(100); s.setUserAgentString(s.getUserAgentString() + " BuraqApp/" + BuildConfig.VERSION_NAME);
        if (engine(s.getUserAgentString()) < 87 && !oldAccepted) { old(); return; }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true); web.addJavascriptInterface(new Bridge(), "BuraqApp"); web.setWebViewClient(new Pages()); web.setWebChromeClient(new Chrome());
        web.setDownloadListener((u, agent, about, type, size) -> { if (u.startsWith("data:") && u.contains(";base64,")) new Bridge().save("buraq-" + System.currentTimeMillis() / 1000 + ("image/png".equals(type) ? ".png" : ".jpg"), type, u.substring(u.indexOf(',') + 1)); else outside(Uri.parse(u)); });
         web.loadUrl(server + path);
    }
    private boolean own(Uri u) { Uri s = Uri.parse(server); return s.getScheme().equals(u.getScheme()) && s.getAuthority().equals(u.getAuthority()); }
    private void outside(Uri u) { if (!"https http tel mailto geo sms whatsapp tg".contains(String.valueOf(u.getScheme()))) return; try { startActivity(new Intent("tel".equals(u.getScheme()) ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { Toast.makeText(this, "لا يوجد تطبيق يفتح هذا الرابط", Toast.LENGTH_SHORT).show(); } }

    private class Pages extends WebViewClient {
        private boolean failed;
        @Override public void onPageStarted(WebView v, String u, android.graphics.Bitmap i) { failed = false; if (tracking) track(false); } // a new page asks again
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { if (own(r.getUrl())) return false; if (r.isForMainFrame()) { outside(r.getUrl()); return true; } return false; }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) { failed = true; lost(); } }
        @Override public void onPageFinished(WebView v, String u) {
            if (failed || v != web) return; if (cover != null) { root.removeView(cover); cover = null; } v.requestFocus();
            work();
        }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { if (v == web) { root.removeView(v); v.destroy(); web = null; long now = android.os.SystemClock.elapsedRealtime(); boolean again = now - crashed < 60_000; crashed = now; if (again) lost(); else open(); } return true; }
    }
    private class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (picker != null) picker.onReceiveValue(null); picker = cb; cameraOnly = p.isCaptureEnabled(); many = p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED || !getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) pick(); else requestPermissions(new String[]{Manifest.permission.CAMERA}, ASK_CAMERA); return true;
        }
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            if (!own(Uri.parse(origin))) { cb.invoke(origin, false, false); return; } if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) { cb.invoke(origin, true, false); return; }
            place = cb; placeOrigin = origin; requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_PLACE);
        }
    }
    private void work() {
        if (BuildConfig.WORKING.isEmpty()) return; Intent w = new Intent(this, Working.class).putExtra("place", BuildConfig.TRACK && tracking);
        try { if (Build.VERSION.SDK_INT >= 26) startForegroundService(w); else startService(w); } catch (RuntimeException ignored) { } // not allowed while in the background; the next start does it
    }

    // ---------- where the phone is ----------
    private boolean tracking;
    private final LocationListener spot = new LocationListener() { // every method written out: phones before Android 11 have no defaults for them
        @Override public void onLocationChanged(Location l) { place(l); }
        @Override public void onStatusChanged(String p, int s, Bundle b) { }
        @Override public void onProviderEnabled(String p) { }
        @Override public void onProviderDisabled(String p) { }
    };
    private void place(Location l) { if (web != null && tracking) web.evaluateJavascript(String.format(java.util.Locale.US, "window.buraqPlace&&buraqPlace(%.6f,%.6f)", l.getLatitude(), l.getLongitude()), null); }
    private void noPlace(int code) { if (web != null) web.evaluateJavascript("window.buraqPlace&&buraqPlace(null,null," + code + ")", null); }
    private boolean mayPlace() { return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED; }
    /** Starts while the driver looks at the app; the notice in the status bar then keeps it going with the screen off. */
    private void track(boolean on) {
        LocationManager m = (LocationManager) getSystemService(LOCATION_SERVICE); m.removeUpdates(spot); boolean was = tracking; tracking = on; if (!on) { if (was) work(); return; }
        if (!mayPlace()) { requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_TRACK); return; }
        boolean any = false; Location best = null;
        for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) try { if (!m.getAllProviders().contains(p)) continue; m.requestLocationUpdates(p, 5000, 0, spot, Looper.getMainLooper()); any |= m.isProviderEnabled(p); Location l = m.getLastKnownLocation(p); if (l != null && System.currentTimeMillis() - l.getTime() < 120_000 && (best == null || l.getTime() > best.getTime())) best = l; } catch (SecurityException | IllegalArgumentException ignored) { } // only the approximate place was allowed
        if (best != null) place(best); else if (!any) noPlace(2); work();
    }

    /** Everything the pages may ask of the phone. */
    private class Bridge {
        /** The page can believe it is on view while the screen is off, so the phone decides: nothing is shown only when someone is looking at this app. */
        @JavascriptInterface public void notify(String title, String body) { runOnUiThread(() -> { if (!front || !((PowerManager) getSystemService(POWER_SERVICE)).isInteractive()) Alerts.show(MainActivity.this, title, body); }); }
        @JavascriptInterface public void tryAlert(String title, String body) { runOnUiThread(() -> Alerts.show(MainActivity.this, title, body)); }
        @JavascriptInterface public boolean alertsAllowed() { return Build.VERSION.SDK_INT < 24 || Alerts.manager(MainActivity.this).areNotificationsEnabled(); }
        @JavascriptInterface public void track(boolean on) { runOnUiThread(() -> MainActivity.this.track(on)); }
        /** Google signs nobody in inside an app's own page: the phone's browser does it and comes back with a ticket. */
        @JavascriptInterface public void google(String challenge) { if (challenge.matches("[0-9a-f]{64}")) runOnUiThread(() -> outside(Uri.parse(server + BuildConfig.PATH + "login?phone=" + challenge))); }
        @JavascriptInterface public boolean background() { return !BuildConfig.WORKING.isEmpty(); }
        @JavascriptInterface public void save(String name, String type, String data) {
            String file = name.replaceAll("[\\\\/:*?\"<>|]", "-"); String said;
            try {
                byte[] b = Base64.decode(data, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) { ContentValues v = new ContentValues(); v.put(MediaStore.Downloads.DISPLAY_NAME, file); v.put(MediaStore.Downloads.MIME_TYPE, type); try (OutputStream o = getContentResolver().openOutputStream(getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v))) { o.write(b); } said = "حُفظ في التنزيلات: " + file; }
                else { File f = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), file); try (OutputStream o = new FileOutputStream(f)) { o.write(b); } said = "حُفظ في " + f.getPath(); }
            } catch (Exception e) { said = "تعذّر حفظ الملف"; }
            String t = said; runOnUiThread(() -> Toast.makeText(MainActivity.this, t, Toast.LENGTH_LONG).show());
        }
    }

    // ---------- photos and permissions ----------
    private void pick() {
        boolean camera = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED; Photos.file(this).delete();
        Intent shot = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, Photos.uri(this)).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION); shot.setClipData(android.content.ClipData.newRawUri("", Photos.uri(this)));
        Intent gallery = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many); Intent i = cameraOnly && camera ? shot : Intent.createChooser(gallery, "اختر صورة"); if (camera && !cameraOnly) i.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{shot});
        try { startActivityForResult(i, PICK); } catch (ActivityNotFoundException | SecurityException e) { try { startActivityForResult(gallery, PICK); } catch (ActivityNotFoundException x) { picker.onReceiveValue(null); picker = null; } }
    }
    @Override protected void onActivityResult(int code, int result, Intent d) {
        super.onActivityResult(code, result, d); if (code != PICK || picker == null) return; Uri[] out = null;
        if (result == RESULT_OK) { android.content.ClipData c = d == null ? null : d.getClipData(); if (many && c != null && c.getItemCount() > 0) { out = new Uri[c.getItemCount()]; for (int n = 0; n < out.length; n++) out[n] = c.getItemAt(n).getUri(); } else if (d != null && d.getData() != null) out = new Uri[]{d.getData()}; else if (Photos.file(this).length() > 0) out = new Uri[]{Photos.uri(this)}; } picker.onReceiveValue(out); picker = null;
    }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        super.onRequestPermissionsResult(code, p, r); boolean ok = false; for (int x : r) ok |= x == PackageManager.PERMISSION_GRANTED;
        if (code == ASK_TRACK && tracking) { if (ok) track(true); else { tracking = false; noPlace(1); } }
        if (code == ASK_CAMERA && picker != null) pick(); if (code == ASK_PLACE && place != null) { place.invoke(placeOrigin, ok, false); place = null; }
    }

    // ---------- leaving ----------
    private boolean front;
    @Override protected void onResume() { super.onResume(); front = true; }
    @Override protected void onPause() { front = false; super.onPause(); }
    @Override public void onBackPressed() {
        if (cover == null && web != null && web.canGoBack()) { web.goBack(); return; } if (cover != null) { super.onBackPressed(); return; }
        AlertDialog.Builder b = new AlertDialog.Builder(this).setMessage(BuildConfig.WORKING.isEmpty() ? "الخروج من التطبيق؟" : "الخروج؟ لن تصلك الطلبات بعد الخروج.").setPositiveButton("خروج", (d, w) -> finishAndRemoveTask()).setNegativeButton("بقاء", null);
        if (BuildConfig.SERVER.isEmpty()) b.setNeutralButton("تغيير الخادم", (d, w) -> setup("")); b.show();
    }
    @Override protected void onDestroy() { ((LocationManager) getSystemService(LOCATION_SERVICE)).removeUpdates(spot); if (isFinishing()) stopService(new Intent(this, Working.class)); if (web != null) web.destroy(); super.onDestroy(); }
}
