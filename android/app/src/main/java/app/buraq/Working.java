package app.buraq;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Keeps the store and driver apps connected while the screen is off, so a new order still rings. Ends when the app is swiped away. */
public class Working extends Service {
    private PowerManager.WakeLock cpu; private WifiManager.WifiLock wifi;
    @Override public IBinder onBind(Intent i) { return null; }
    @Override public void onCreate() {
        super.onCreate(); Alerts.channels(this); show(false);
        cpu = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "buraq:orders"); cpu.acquire();
        wifi = ((WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "buraq:orders"); wifi.acquire();
    }
    /** With "place" the system lets the driver's position be read while the screen is off. */
    private void show(boolean place) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        Notification n = Alerts.builder(this, Alerts.WORK).setContentTitle(getString(R.string.app_name)).setContentText(BuildConfig.WORKING).setSmallIcon(R.drawable.bolt).setOngoing(true).setContentIntent(open).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE | (place ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0)); else if (place && Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(1, n);
    }
    @Override public int onStartCommand(Intent i, int f, int id) { show(i != null && i.getBooleanExtra("place", false)); return START_NOT_STICKY; }
    @Override public void onTaskRemoved(Intent i) { stopSelf(); }
    @Override public void onDestroy() { if (cpu != null && cpu.isHeld()) cpu.release(); if (wifi != null && wifi.isHeld()) wifi.release(); super.onDestroy(); }
}
