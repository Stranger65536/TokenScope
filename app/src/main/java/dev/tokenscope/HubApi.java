package dev.tokenscope;

import android.os.SystemClock;
import android.util.JsonReader;
import android.util.JsonToken;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.StringReader;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

/** GET-only Worker transport. No HTTP body, exception detail or header is copied into an error. */
final class HubApi {
    // This cap is applied after Android's transparent gzip decoding.
    private static final int MAX_BYTES = 16 * 1024 * 1024;
    private HubApi() {}

    static final class Failure extends Exception {
        private static final long serialVersionUID = 1L;

        Failure(String message) {
            super(message);
        }
    }

    static String get(HubStore.Connection hub, String path) throws Failure {
        if (!HubEndpoint.allowed(path)) throw new Failure("Unsupported hub endpoint.");
        HttpsURLConnection request = null;
        try {
            request = (HttpsURLConnection) new URL(hub.url + path).openConnection();
            request.setRequestMethod("GET");
            request.setInstanceFollowRedirects(false);
            request.setConnectTimeout(12_000);
            request.setReadTimeout(20_000);
            request.setUseCaches(false);
            request.setRequestProperty("Cache-Control", "no-store");
            request.setRequestProperty("Accept", "application/json");
            request.setRequestProperty("Authorization", "Bearer " + hub.secret);
            int status = request.getResponseCode();
            if (status != 200) throw httpFailure(status);
            if (request.getContentLengthLong() > MAX_BYTES) throw tooLarge();
            String json;
            try (InputStream in = request.getInputStream()) {
                json = readBounded(in);
            }
            validate(json, path.equals("/api/stats"));
            return json;
        } catch (SocketTimeoutException ex) {
            throw new Failure("The hub timed out. Try refreshing.");
        } catch (SSLException ex) {
            throw new Failure("Could not verify the HTTPS connection. Check the hub URL and certificate.");
        } catch (UnknownHostException ex) {
            throw new Failure("Hub address unavailable. Check the URL and network.");
        } catch (IOException ex) {
            throw new Failure("Could not reach the hub. Check your connection and try again.");
        } finally {
            if (request != null) request.disconnect();
        }
    }

    private static Failure httpFailure(int status) {
        String message;
        if (status == 401 || status == 403) message = "Access denied. Check your hub secret and access rules.";
        else if (status >= 300 && status < 400) message = "Redirect blocked. Enter the final HTTPS hub address.";
        else if (status == 404) message = "Hub route not found. Check the URL and Worker version.";
        else if (status == 409) message = "Data changed during sync. Refresh to get the latest revision.";
        else if (status == 429) message = "Too many requests. Please try again later.";
        else if (status == 503) message = "Hub unavailable. Check the Worker and its shared secret.";
        else message = "The hub could not complete the request.";
        return new Failure(message + " (HTTP " + status + ")");
    }

    private static Failure tooLarge() {
        return new Failure("Hub response exceeds the 16 MiB limit.");
    }

    private static String readBounded(InputStream in) throws IOException, Failure {
        long deadline = SystemClock.elapsedRealtime() + 45_000;
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(8192);
        byte[] buffer = new byte[16384];
        int n;
        while ((n = in.read(buffer)) != -1) {
            if (Thread.currentThread().isInterrupted()) throw new Failure("Request cancelled.");
            if (SystemClock.elapsedRealtime() > deadline) throw new SocketTimeoutException();
            if (bytes.size() + n > MAX_BYTES) throw tooLarge();
            bytes.write(buffer, 0, n);
        }
        return bytes.toString(StandardCharsets.UTF_8.name());
    }

    // Keep the wire JSON intact. In particular, project-page digests are sensitive to
    // property order and the exact JS representation of numbers.
    private static void validate(String raw, boolean requireStats) throws Failure {
        try (JsonReader input = new JsonReader(new StringReader(raw))) {
            boolean validPeriods = false;
            input.beginObject();
            while (input.hasNext()) {
                String key = input.nextName();
                if (requireStats && key.equals("periods")) {
                    validPeriods = checkPeriods(input);
                } else {
                    input.skipValue();
                }
            }
            input.endObject();
            if (input.peek() != JsonToken.END_DOCUMENT || (requireStats && !validPeriods)) {
                throw new Failure("Expected Token Monitor usage data. Check the hub URL and version.");
            }
        } catch (IOException | IllegalStateException | NumberFormatException ex) {
            throw new Failure("The hub did not return valid JSON. Check the Worker URL and access rules.");
        }
    }

    private static boolean checkPeriods(JsonReader input) throws IOException {
        int mask = 0;
        input.beginObject();
        while (input.hasNext()) {
            String name = input.nextName();
            int bit = name.equals("today") ? 1 : name.equals("month") ? 2 : name.equals("allTime") ? 4 : 0;
            if (bit == 0) {
                input.skipValue();
                continue;
            }
            input.beginObject();
            boolean found = false;
            while (input.hasNext()) {
                if ("totalTokens".equals(input.nextName()) && input.peek() == JsonToken.NUMBER) {
                    double count = input.nextDouble();
                    found = count >= 0 && Double.isFinite(count);
                } else input.skipValue();
            }
            input.endObject();
            if (found) mask |= bit;
        }
        input.endObject();
        return mask == 7;
    }
}
