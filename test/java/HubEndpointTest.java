package dev.tokenscope;

/** Standalone JDK test for the native transport's URL, path and header boundaries. */
public final class HubEndpointTest {
    private static void check(boolean expression, String label) {
        if (!expression) throw new AssertionError(label);
    }

    private static void reject(Runnable task, String label) {
        try {
            task.run();
            throw new AssertionError(label);
        } catch (IllegalArgumentException expected) {
            // Expected rejection at the boundary.
        }
    }

    public static void main(String[] args) {
        String base = "https://my-monitor.demo.workers.dev";
        for (String suffix : new String[]{"", "/", "/api", "/api/", "/api/stats", "/api/stats/"}) {
            check(base.equals(HubEndpoint.normalize("  " + base + suffix + "  ")), suffix);
        }
        check("https://example.org:8443/my-route".equals(
                HubEndpoint.normalize("HTTPS://Example.ORG:8443/my-route/api/stats")), "prefix");
        for (String url : new String[]{
                "", "example.org", "http://example.org", "file:///example.org", "https:///example.org",
                "https://user:pass@example.org", "https://example.org?secret=value", base + "#section",
                base + "/x/../y", base + "/%2e%2e", base + "/a//b", base + ":65536", base + ":0",
                "https://first.example.org\\@second.example.org", base + "/a\nHeader:b"
        }) reject(() -> HubEndpoint.normalize(url), url);

        for (String path : new String[]{
                "/api/sync/settings/modelAliases", "/api/sync/settings/customPricing",
                "/api/sync/settings/limitAccountPresentation", "/api/stats", "/api/history", "/api/devices", "/api/health", "/api/subscriptions",
                "/api/fixed-ranges?deviceId=work-laptop&daily=1",
                "/api/fixed-ranges?deviceId=cloud%2Fwest+1&revision=abc%3A1&page=63&daily=1",
                "/api/all-time-projects?deviceId=%E2%82%AC123",
                "/api/all-time-projects?deviceId=abc&revision=a9e85b&page=0"
        }) check(HubEndpoint.allowed(path), path);
        for (String path : new String[]{
                "/api/ingest", "/api/sync/settings/unknown", "/api/stats?secret=1", "/api/stats/stream", "/api/devices/host",
                "/api/fixed-ranges?deviceId=x&page=0", "/api/fixed-ranges?deviceId=x#sub",
                "/api/fixed-ranges?deviceId=x&deviceId=y", "/api/all-time-projects?deviceId=y&daily=1",
                "/api/fixed-ranges?deviceId=x&secret=1", "/api/fixed-ranges?deviceId=%zz",
                "//example.org/api/stats", "https://example.org/api/stats", "/api/history\r\nX-Header:yes"
        }) check(!HubEndpoint.allowed(path), path);
        check("abc123".equals(HubEndpoint.secret(" abc123 ")), "trim");
        for (String bad : new String[]{" ", "abc\r\nX-Test: 1", "abc\u0000xyz", "a".repeat(4097)}) {
            reject(() -> HubEndpoint.secret(bad), "invalid secret");
        }
        System.out.println("HubEndpointTest passed");
    }
}
