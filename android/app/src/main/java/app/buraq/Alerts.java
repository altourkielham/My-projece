package app.buraq;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

final class Alerts {
    static final String ORDERS = "orders", WORK = "work";
    private Alerts() {}
    static NotificationManager manager(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }
    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel o = new NotificationChannel(ORDERS, "الطلبات", NotificationManager.IMPORTANCE_HIGH); o.enableVibration(true); o.setVibrationPattern(new long[]{0, 400, 200, 400, 200, 400}); o.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager(c).createNotificationChannel(o); manager(c).createNotificationChannel(new NotificationChannel(WORK, "استقبال الطلبات في الخلفية", NotificationManager.IMPORTANCE_LOW));
    }
    static Notification.Builder builder(Context c, String channel) { return Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channel) : new Notification.Builder(c).setPriority(ORDERS.equals(channel) ? Notification.PRIORITY_HIGH : Notification.PRIORITY_LOW).setDefaults(ORDERS.equals(channel) ? Notification.DEFAULT_ALL : 0); }
    static void show(Context c, String title, String body) {
        channels(c); PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        manager(c).notify(2, builder(c, ORDERS).setContentTitle(title).setContentText(body).setSmallIcon(R.drawable.bolt).setAutoCancel(true).setContentIntent(open).build());
    }
}
