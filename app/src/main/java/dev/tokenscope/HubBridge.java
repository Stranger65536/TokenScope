package dev.tokenscope;

import android.content.Context;
import android.webkit.JavascriptInterface;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * The sole entry point from the bundled dashboard. Only the connect call takes a
 * secret. Reads use the verified native configuration and return data, never the key.
 */
final class HubBridge {
    interface Host {
        void evaluate(String script);
        void exit();
    }

    private final Host host;
    private final HubStore store;
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(
            3, 3, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(48));
    private final Object lock = new Object();
    private volatile int generation;
    private boolean closed;
    private HubStore.Connection active;

    HubBridge(Context context, Host host) {
        this.host = host;
        store = new HubStore(context);
        workers.allowCoreThreadTimeOut(true);
    }

    @JavascriptInterface
    public void request(String id, String action, String payloadJson) {
        if (id == null || id.length() > 256 || action == null) return;
        if ("exit".equals(action)) {
            host.exit();
            return;
        }
        if (payloadJson == null || payloadJson.length() > 32768) {
            error(id, "Invalid request.");
            return;
        }
        final int version;
        synchronized (lock) {
            if (closed) return;
            // A new connection attempt or disconnect invalidates pending work.
            if ("connect".equals(action) || "disconnect".equals(action)) generation++;
            version = generation;
        }
        try {
            workers.execute(() -> {
                try {
                    String result = run(action, new JSONObject(payloadJson), version);
                    String script = reply(id, result);
                    ensureCurrent(version);
                    host.evaluate(script);
                } catch (HubApi.Failure failure) {
                    error(id, failure.getMessage());
                } catch (JSONException malformed) {
                    error(id, "Invalid request.");
                } catch (Exception unavailable) {
                    // Exceptions can contain private input, URLs or platform internals.
                    error(id, "Could not access secure storage. Disconnect and reconnect your hub.");
                }
            });
        } catch (RejectedExecutionException busy) {
            error(id, "Sync is busy. Wait for the current refresh to finish.");
        }
    }

    private void ensureCurrent(int version) throws HubApi.Failure {
        if (generation != version) throw new HubApi.Failure("Connection changed. Refresh to try again.");
    }

    private String run(String action, JSONObject payload, int version) throws Exception {
        if ("connect".equals(action)) {
            HubStore.Connection candidate;
            try {
                candidate = new HubStore.Connection(
                        HubEndpoint.normalize(payload.optString("url", "")),
                        HubEndpoint.secret(payload.optString("secret", "")));
            } catch (IllegalArgumentException invalid) {
                throw new HubApi.Failure(invalid.getMessage());
            }
            ensureCurrent(version);
            String stats = HubApi.get(candidate, "/api/stats");
            synchronized (lock) {
                ensureCurrent(version);
                store.save(candidate);
                active = candidate;
            }
            return "{\"connected\":true,\"url\":" + JSONObject.quote(candidate.url) + ",\"stats\":" + stats + "}";
        }

        HubStore.Connection connection;
        synchronized (lock) {
            ensureCurrent(version);
            if ("disconnect".equals(action)) {
                active = null;
                store.clear();
                return "{}";
            }
            if (active == null) active = store.read();
            connection = active;
        }
        switch (action) {
            case "config":
                return connection == null ? "{\"connected\":false,\"url\":\"\"}" : connection.status();
            case "get":
                if (connection == null) throw new HubApi.Failure("Connect your hub first.");
                return HubApi.get(connection, payload.optString("path", ""));
            default:
                throw new HubApi.Failure("Unknown request.");
        }
    }

    // Data crosses the bridge as a quoted string. JSON.parse preserves literal keys
    // such as "__proto__" and avoids interpreting any response as JavaScript source.
    private static String quote(String value) {
        return JSONObject.quote(value).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private static String reply(String id, String result) {
        return "(()=>{let value;try{value=JSON.parse(" + quote(result)
                + ")}catch(e){window.onNative(" + quote(id)
                + ",false,'Invalid JSON from hub.');return;}window.onNative("
                + quote(id) + ",true,value)})()";
    }

    private void error(String id, String message) {
        host.evaluate("window.onNative(" + quote(id) + ",false," + quote(message) + ")");
    }

    void close() {
        synchronized (lock) {
            generation++;
            closed = true;
            active = null;
        }
        workers.shutdownNow();
    }
}
