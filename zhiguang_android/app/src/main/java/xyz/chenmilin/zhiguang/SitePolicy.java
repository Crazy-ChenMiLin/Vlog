package xyz.chenmilin.zhiguang;

import java.net.URI;

/** Navigation policy shared by top-level links and attachment selection. */
final class SitePolicy {
    private final URI origin;

    SitePolicy(String origin) {
        this.origin = URI.create(origin);
    }

    boolean staysInApp(String url) {
        URI uri = parse(url);
        return isHttps(uri) && origin.getHost().equalsIgnoreCase(uri.getHost())
                && port(origin) == port(uri);
    }

    boolean opensInBrowser(String url) {
        URI uri = parse(url);
        return isHttps(uri) && !staysInApp(url);
    }

    private static boolean isHttps(URI uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
                && uri.getHost() != null && uri.getRawUserInfo() == null;
    }

    private static int port(URI uri) {
        return uri.getPort() == -1 ? 443 : uri.getPort();
    }

    private static URI parse(String url) {
        if (url == null) return null;
        try { return URI.create(url); }
        catch (IllegalArgumentException malformed) { return null; }
    }
}
