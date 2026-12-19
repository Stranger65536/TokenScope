package dev.tokenscope;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** One configured HTTPS origin and an optional deployment prefix. No general URL loader. */
final class HubEndpoint {
    private HubEndpoint() {}

    static String normalize(String input) {
        String text = input == null ? "" : input.trim();
        if (text.length() > 2048 || text.indexOf('\\') >= 0) throw invalidHub();
        try {
            URI uri = new URI(text).parseServerAuthority();
            String authority = uri.getRawAuthority();
            String path = uri.getRawPath();
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                    || authority == null || authority.endsWith(":") || authority.contains("%")
                    || uri.getRawUserInfo() != null || uri.getRawQuery() != null
                    || uri.getRawFragment() != null || uri.getPort() == 0 || uri.getPort() > 65535
                    || path == null || path.contains("//")) throw invalidHub();
            if (path.endsWith("/")) path = path.substring(0, path.length() - 1);
            for (String part : path.split("/")) {
                if (part.equals(".") || part.equals("..") || !part.matches("[A-Za-z0-9_.~-]*")) {
                    throw invalidHub();
                }
            }
            if (path.endsWith("/api/stats")) path = path.substring(0, path.length() - 10);
            else if (path.endsWith("/api")) path = path.substring(0, path.length() - 4);
            return "https://" + authority.toLowerCase(Locale.ROOT) + path;
        } catch (URISyntaxException error) {
            throw invalidHub();
        }
    }

    private static IllegalArgumentException invalidHub() {
        return new IllegalArgumentException("Enter an HTTPS hub URL without a login, query or fragment.");
    }

    static String secret(String input) {
        String value = input == null ? "" : input.trim();
        if (value.length() > 4096 || !value.matches("[ -~]+")) {
            throw new IllegalArgumentException("Enter the hub's shared secret using printable ASCII.");
        }
        return value;
    }

    static boolean allowed(String path) {
        if (path == null || path.length() > 8192) return false;
        switch (path) {
            case "/api/stats":
            case "/api/history":
            case "/api/devices":
            case "/api/subscriptions":
            case "/api/sync/settings/modelAliases":
            case "/api/sync/settings/customPricing":
            case "/api/sync/settings/limitAccountPresentation":
            case "/api/health":
                return true;
            default:
                break;
        }

        boolean ranges = path.startsWith("/api/fixed-ranges?");
        if (!ranges && !path.startsWith("/api/all-time-projects?")) return false;
        Set<String> seen = new HashSet<>();
        for (String pair : path.substring(path.indexOf('?') + 1).split("&", -1)) {
            int split = pair.indexOf('=');
            if (split <= 0) return false;
            String key = pair.substring(0, split);
            String value = pair.substring(split + 1);
            if (!seen.add(key) || value.isEmpty()) return false;
            switch (key) {
                case "deviceId":
                case "revision":
                    // URLSearchParams and encodeURIComponent both produce valid values.
                    if (!value.matches("[A-Za-z0-9_~.!*'()+%:-]+")
                            || value.replaceAll("%[0-9a-fA-F]{2}", "").contains("%")) return false;
                    break;
                case "daily":
                    if (!ranges || !value.equals("1")) return false;
                    break;
                case "page":
                    if (!value.matches("[0-9]{1,4}")) return false;
                    break;
                default:
                    return false;
            }
        }
        return seen.contains("deviceId") && seen.contains("page") == seen.contains("revision");
    }
}
