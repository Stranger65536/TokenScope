package dev.tokenscope;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Runs only in the debug test APK. UI checks are limited to a fresh app in demo mode. */
public final class DashboardSmoke extends Instrumentation {
    private Activity host;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        start();
    }

    private static WebView webView(View v) {
        if (v instanceof WebView) return (WebView) v;
        if (v instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) v;
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView found = webView(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private void expect(String expression, String label) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 45_000;
        while (SystemClock.elapsedRealtime() < deadline) {
            ArrayBlockingQueue<Boolean> replies = new ArrayBlockingQueue<>(1);
            runOnMainSync(() -> {
                WebView view = webView(host.getWindow().getDecorView());
                if (view == null) {
                    replies.offer(false);
                    return;
                }
                view.evaluateJavascript("Boolean(" + expression + ")",
                        answer -> replies.offer("true".equals(answer)));
            });
            if (Boolean.TRUE.equals(replies.poll(3, TimeUnit.SECONDS))) return;
            SystemClock.sleep(250);
        }
        throw new AssertionError("Timed out at " + label);
    }

    private void tap(String action) throws Exception {
        expect("(()=>{const b=document.querySelector('button[data-action=\"" + action
                + "\"]');if(!b)return false;b.click();return true})()", action);
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        int code = Activity.RESULT_CANCELED;
        try {
            // Avoid launching a configured client and never modify a saved hub.
            if (getTargetContext().getSharedPreferences("hub", 0).contains("connection")) {
                throw new IllegalStateException("Use an unconfigured debug install.");
            }
            Intent intent = new Intent(getTargetContext(), MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            host = startActivitySync(intent);
            expect("window.Native && document.querySelector('.welcome [data-action=demo]')", "welcome");
            tap("config");
            expect("document.querySelector('#secret[type=password]')", "connection form");
            tap("close");
            tap("demo");
            expect("document.querySelector('.big')?.textContent==='21.31M' && document.querySelector('#graph svg')", "overview");
            tap("period:today");
            expect("document.querySelector('.big')?.textContent==='4.56M'", "today");
            tap("tab:1");
            expect("document.querySelector('.ring svg')", "model breakdown");
            tap("tab:2");
            tap("session:0");
            expect("document.querySelector('.sheet')?.textContent.includes('Session ID')", "session");
            tap("close");
            tap("tab:3");
            expect("document.querySelector('main')?.textContent.includes('Subscriptions')", "hub");
            result.putString("stream", "TokenScope device smoke test passed\n");
            code = Activity.RESULT_OK;
        } catch (Throwable failure) {
            result.putString("stream", "TokenScope device smoke test failed. " + failure + "\n");
        } finally {
            if (host != null) runOnMainSync(host::finish);
            finish(code, result);
        }
    }
}
