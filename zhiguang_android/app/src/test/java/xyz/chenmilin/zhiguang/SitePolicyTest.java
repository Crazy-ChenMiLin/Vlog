package xyz.chenmilin.zhiguang;

import static org.junit.Assert.*;
import org.junit.Test;

public final class SitePolicyTest {
    private final SitePolicy policy = new SitePolicy("https://web.chenmilin.xyz");

    @Test public void onlyTrustedOriginIsRenderedInApp() {
        assertTrue(policy.staysInApp("https://WEB.chenmilin.xyz:443/login?return=%2F"));
        assertFalse(policy.staysInApp("https://web.chenmilin.xyz:444/"));
        assertFalse(policy.staysInApp("https://web.chenmilin.xyz.evil.example/"));
        assertFalse(policy.staysInApp("https://user@web.chenmilin.xyz/"));
        assertFalse(policy.staysInApp("http://web.chenmilin.xyz/"));
    }

    @Test public void onlyOrdinaryExternalHttpsNavigatesOutside() {
        assertTrue(policy.opensInBrowser("https://example.org/docs"));
        assertFalse(policy.opensInBrowser("https://web.chenmilin.xyz/"));
        for (String url : new String[]{null, "intent://launch", "javascript:alert(1)", "file:///data/local", "https://[broken"}) {
            assertFalse(policy.opensInBrowser(url));
            assertFalse(policy.staysInApp(url));
        }
    }
}
