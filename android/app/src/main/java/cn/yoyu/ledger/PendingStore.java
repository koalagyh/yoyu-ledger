package cn.yoyu.ledger;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.List;

/**
 * 支付通知暂存：应用没在前台时收到的通知先落盘，
 * 下次打开账本时补推给前端，避免漏账。
 */
final class PendingStore {

    private static final String PREF = "ledger_pending";
    private static final String KEY = "payments";
    private static final int MAX = 200;

    private PendingStore() {
    }

    private static SharedPreferences prefs(Context ctx) {
        Context c = ctx == null ? null : ctx.getApplicationContext();
        if (c == null) return null;
        return c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
    }

    static synchronized void push(Context ctx, String raw) {
        if (raw == null || raw.trim().isEmpty()) return;
        SharedPreferences p = prefs(ctx);
        if (p == null) return;
        JSONArray arr = read(p);
        if (arr.length() >= MAX) {
            JSONArray trimmed = new JSONArray();
            for (int i = 1; i < arr.length(); i++) trimmed.put(arr.optString(i));
            arr = trimmed;
        }
        arr.put(raw.trim());
        p.edit().putString(KEY, arr.toString()).apply();
    }

    /** 取走全部待处理通知（取完即清空） */
    static synchronized List<String> drain(Context ctx) {
        List<String> out = new ArrayList<>();
        SharedPreferences p = prefs(ctx);
        if (p == null) return out;
        JSONArray arr = read(p);
        for (int i = 0; i < arr.length(); i++) {
            String s = arr.optString(i);
            if (s != null && !s.isEmpty()) out.add(s);
        }
        p.edit().remove(KEY).apply();
        return out;
    }

    static synchronized String peekJson(Context ctx) {
        SharedPreferences p = prefs(ctx);
        if (p == null) return "[]";
        return read(p).toString();
    }

    private static JSONArray read(SharedPreferences p) {
        try {
            return new JSONArray(p.getString(KEY, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }
}
