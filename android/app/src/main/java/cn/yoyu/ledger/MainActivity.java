package cn.yoyu.ledger;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * 套壳主界面：用 WebView 加载同一份前端代码（assets/www），
 * 通过 https://appassets.androidplatform.net 提供安全来源，
 * 这样 IndexedDB / localStorage / 文件 API 都能正常用。
 */
public class MainActivity extends Activity {

    public static MainActivity instance;

    private WebView web;
    private ValueCallback<Uri[]> pendingFileCallback;

    private static final int REQ_FILE = 4001;
    private static final int REQ_PERM = 4002;
    private static final int REQ_SAVE = 4003;

    private String saveToken;
    private String saveName;
    private byte[] saveBytes;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;

        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                if ("https".equals(scheme) && "appassets.androidplatform.net".equals(uri.getHost())) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = callback;
                try {
                    startActivityForResult(buildFileIntent(params), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    pendingFileCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        boolean needCamera = false;
<<<<<<< HEAD
                        boolean needAudio = false;
                        for (String r : request.getResources()) {
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needCamera = true;
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) needAudio = true;
                        }
                        boolean ok = (!needCamera || hasPerm(Manifest.permission.CAMERA))
                                && (!needAudio || hasPerm(Manifest.permission.RECORD_AUDIO));
=======
                        for (String r : request.getResources()) {
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needCamera = true;
                        }
                        // 语音输入已下线：音频采集一律拒绝，不给权限弹窗
                        boolean ok = !needCamera || hasPerm(Manifest.permission.CAMERA);
>>>>>>> main
                        if (ok) request.grant(request.getResources());
                        else {
                            request.deny();
                            askRuntimePermissions();
                        }
                    }
                });
            }
        });

        web.addJavascriptInterface(new LedgerBridge(this), "NativeLedger");
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html");

        askRuntimePermissions();
    }

    // 文件选择器跟着 <input accept> 走：拍照是 image/*，账单导入是 .xlsx/.csv
    // 只给扩展名时系统认不出 MIME，退回 */*，否则账单文件在列表里是灰的、选不中
    private Intent buildFileIntent(WebChromeClient.FileChooserParams params) {
        String[] accept = params != null ? params.getAcceptTypes() : null;
        List<String> mimes = new ArrayList<>();
        if (accept != null) {
            for (String t : accept) {
                if (t == null) continue;
                String v = t.trim();
                if (v.isEmpty() || v.startsWith(".")) continue;
                if (!mimes.contains(v)) mimes.add(v);
            }
        }
        Intent content = new Intent(Intent.ACTION_GET_CONTENT);
        content.addCategory(Intent.CATEGORY_OPENABLE);
        if (mimes.isEmpty()) {
            content.setType("*/*");
        } else if (mimes.size() == 1) {
            content.setType(mimes.get(0));
        } else {
            content.setType("*/*");
            content.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        }
        return Intent.createChooser(content, "选择文件");
    }

    private boolean hasPerm(String perm) {
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
    }

    private void askRuntimePermissions() {
        List<String> need = new ArrayList<>();
<<<<<<< HEAD
        if (!hasPerm(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
        if (!hasPerm(Manifest.permission.RECORD_AUDIO)) need.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && !hasPerm(Manifest.permission.POST_NOTIFICATIONS)) {
            need.add(Manifest.permission.POST_NOTIFICATIONS);
        }
=======
        // 上架合规：只申请拍照凭证需要的相机权限。
        // 麦克风（语音已下线）与通知发送权限（App 不推送通知）都不再申请；
        // 读取支付通知走系统「通知使用权」，由用户手动开启，不走运行时权限。
        if (!hasPerm(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
>>>>>>> main
        if (!need.isEmpty()) {
            requestPermissions(need.toArray(new String[0]), REQ_PERM);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_FILE) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                } else if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                }
            }
            if (pendingFileCallback != null) {
                pendingFileCallback.onReceiveValue(result);
                pendingFileCallback = null;
            }
            return;
        }

        if (requestCode == REQ_SAVE) {
            boolean ok = false;
            String path = "";
            if (resultCode == RESULT_OK && data != null && data.getData() != null && saveBytes != null) {
                Uri uri = data.getData();
                try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                    if (os != null) {
                        os.write(saveBytes);
                        os.flush();
                        ok = true;
                        path = uri.toString();
                    }
                } catch (Exception e) {
                    ok = false;
                }
            }
            callJs("window.__nativeSaveResult && window.__nativeSaveResult("
                    + JSONObject.quote(saveToken == null ? "" : saveToken) + ","
                    + (ok ? "true" : "false") + ","
                    + JSONObject.quote(path) + ")");
            if (ok) {
                Toast.makeText(this, "已保存 " + (saveName == null ? "备份文件" : saveName), Toast.LENGTH_LONG).show();
            }
            saveToken = null;
            saveName = null;
            saveBytes = null;
        }
    }

    /** 由原生层发起「另存为」：把字节写到用户选定的位置 */
    void startSave(String name, byte[] bytes, String token) {
        saveName = name;
        saveBytes = bytes;
        saveToken = token;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, saveName);
                try {
                    startActivityForResult(intent, REQ_SAVE);
                } catch (ActivityNotFoundException e) {
                    callJs("window.__nativeSaveResult && window.__nativeSaveResult("
                            + JSONObject.quote(saveToken == null ? "" : saveToken) + ",false,\"\")");
                    Toast.makeText(MainActivity.this, "系统没有文件选择器，无法保存", Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    void callJs(final String script) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (web != null) web.evaluateJavascript(script, null);
            }
        });
    }

    /** 通知服务收到支付通知后调用：先入队，界面在用时立刻推给前端 */
    public static void deliverPayment(String raw) {
        PendingStore.push(MainActivity.instance == null ? null : MainActivity.instance.getApplicationContext(), raw);
        MainActivity act = instance;
        if (act != null) {
            act.flushPending();
        }
    }

    void flushPending() {
        List<String> list = PendingStore.drain(getApplicationContext());
        for (String raw : list) {
            callJs("window.__nativePayment && window.__nativePayment(" + JSONObject.quote(raw) + ")");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        instance = this;
        flushPending();
    }

    @Override
    protected void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        // 系统返回键/手势先交给页面：关弹层，非首页回首页；首页再询问是否退出
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null) {
            web.evaluateJavascript(
                    "(function(){try{return window.App&&App.nav&&App.nav.back?App.nav.back():false;}catch(e){return false;}})()",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            if (value == null || !value.contains("true")) showExitConfirm();
                        }
                    });
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private void showExitConfirm() {
        new AlertDialog.Builder(this)
                .setTitle("退出有余")
                .setMessage("确定退出应用？")
                .setNegativeButton("取消", null)
                .setPositiveButton("退出", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        finishAffinity();
                    }
                })
                .show();
    }
}
