package cn.yoyu.ledger;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * 读取微信、支付宝的支付通知。
 * 只取标题/正文文本，交给前端解析成可确认的记账草稿。
 */
public class PayNotificationService extends NotificationListenerService {

    private static final Set<String> PACKAGES = new HashSet<>(Arrays.asList(
            "com.tencent.mm",                 // 微信
            "com.eg.android.AlipayGphone"     // 支付宝
    ));

    private static final String[] KEYWORDS = {
            "支付", "付款", "收款", "转账", "消费", "退款", "支出", "收入", "已支付", "元"
    };

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || sbn.getPackageName() == null) return;
        if (!PACKAGES.contains(sbn.getPackageName())) return;

        Bundle extras = sbn.getNotification() == null ? null : sbn.getNotification().extras;
        if (extras == null) return;

        String title = str(extras.getCharSequence(Notification.EXTRA_TITLE));
        String text = str(extras.getCharSequence(Notification.EXTRA_TEXT));
        String big = str(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        String body = text.isEmpty() ? big : text;

        String raw = (title + " " + body).trim();
        if (raw.isEmpty()) return;

        boolean relevant = false;
        for (String k : KEYWORDS) {
            if (raw.contains(k)) {
                relevant = true;
                break;
            }
        }
        if (!relevant) return;

        MainActivity.deliverPayment(raw);
    }

    private static String str(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }
}
