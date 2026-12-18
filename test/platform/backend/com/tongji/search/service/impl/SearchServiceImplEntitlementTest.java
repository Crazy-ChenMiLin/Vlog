package com.tongji.search.service.impl;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

@Tag("unit")
class SearchServiceImplEntitlementTest {

    @Test
    void freeContentHasNoEntitlementFlag() {
        assertNull(SearchServiceImpl.resolveHasEntitlement(false, null, false));
        assertNull(SearchServiceImpl.resolveHasEntitlement(false, 1L, true));
    }

    @Test
    void paidContentAnonymousViewerGetsFalse() {
        assertEquals(Boolean.FALSE, SearchServiceImpl.resolveHasEntitlement(true, null, false));
    }

    @Test
    void paidContentLoggedInViewerReflectsPurchase() {
        assertEquals(Boolean.TRUE, SearchServiceImpl.resolveHasEntitlement(true, 1L, true));
        assertEquals(Boolean.FALSE, SearchServiceImpl.resolveHasEntitlement(true, 1L, false));
    }
}
