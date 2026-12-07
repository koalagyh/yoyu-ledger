package cn.yoyu.ledger;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

import org.json.JSONObject;

/**
 * 注入到网页里的 window.NativeLedger，契约见 js/bridge.js。
 * 所有耗时操作都走异步回调：__nativeOcrResult / __nativeSaveResult。
 */
public class LedgerBridge {

    private final MainActivity activity;

    LedgerBridge(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public String getPlatform() {
        return "android";
    }

    @JavascriptInterface
    public String appVersion() {
        return BuildConfig.VERSION_NAME;
    }

    /** 退出应用：由 JS 在首页连续两次同方向横滑并确认后调用 */
    @JavascriptInterface
    public void exitApp() {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                activity.finishAffinity();
            }
        });
    }

    @JavascriptInterface
    public boolean isNative() {
        return true;
    }

    @JavascriptInterface
    public boolean isNotificationAccessGranted() {
        return hasNotificationAccess();
    }

    /** 打开系统的「通知使用权」页面；返回当前是否已授权 */
    @JavascriptInterface
    public boolean requestNotificationPermission() {
        if (!hasNotificationAccess()) {
            try {
                Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(i);
                toast("请在列表里打开「个人账本」的通知使用权");
            } catch (Exception e) {
                toast("系统设置里没有找到通知使用权页面");
            }
        }
        return hasNotificationAccess();
    }

    private boolean hasNotificationAccess() {
        try {
            Context ctx = activity.getApplicationContext();
            String flat = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
            return flat != null && flat.contains(ctx.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    /** 前端注册回调名（实际推送走 window.__nativePayment） */
    @JavascriptInterface
    public void onPaymentNotification(String callbackName) {
        // 无需额外处理：MainActivity 收到通知后直接调用 window.__nativePayment
    }

    @JavascriptInterface
    public String takePendingNotifications() {
        return PendingStore.peekJson(activity.getApplicationContext());
    }

    /** 原生 OCR：base64 图片 -> 文本，结果回填 window.__nativeOcrResult(token, text) */
    @JavascriptInterface
    public void ocrImageAsync(final String base64, final String token) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                String text = "";
                try {
                    byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                    Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    if (bmp == null) throw new IllegalStateException("图片解析失败");
                    TextRecognizer recognizer = TextRecognition.getClient(
                            new ChineseTextRecognizerOptions.Builder().build());
                    Text result = Tasks.await(recognizer.process(InputImage.fromBitmap(bmp, 0)));
                    text = result.getText() == null ? "" : result.getText();
                    recognizer.close();
                    bmp.recycle();
                } catch (Exception e) {
                    text = "";
                }
                activity.callJs("window.__nativeOcrResult && window.__nativeOcrResult("
                        + JSONObject.quote(token == null ? "" : token) + ","
                        + JSONObject.quote(text) + ")");
            }
        }, "ledger-ocr").start();
    }

    /** 原生保存：弹系统「另存为」，结果回填 window.__nativeSaveResult(token, ok, path) */
    @JavascriptInterface
    public void saveFileAsync(String name, String base64, String token) {
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            String safeName = (name == null || name.trim().isEmpty()) ? "账本备份.json" : name.trim();
            activity.startSave(safeName, bytes, token);
        } catch (Exception e) {
            activity.callJs("window.__nativeSaveResult && window.__nativeSaveResult("
                    + JSONObject.quote(token == null ? "" : token) + ",false,\"\")");
        }
    }

    @JavascriptInterface
    public void toast(final String msg) {
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(activity, msg == null ? "" : msg, Toast.LENGTH_SHORT).show();
            }
        });
    }
}
