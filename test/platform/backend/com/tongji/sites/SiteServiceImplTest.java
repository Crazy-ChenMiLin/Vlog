package com.tongji.sites;

import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.sites.api.dto.SiteCategoryResponse;
import com.tongji.sites.api.dto.SiteItemResponse;
import com.tongji.sites.api.dto.SiteListResponse;
import com.tongji.sites.service.impl.SiteServiceImpl;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Tag("unit")
class SiteServiceImplTest {

    private final SiteServiceImpl service = new SiteServiceImpl();

    @Test
    void listsAllSitesAndCategoryCountsByDefault() {
        SiteListResponse response = service.listSites(null, null);

        assertEquals(11, response.total());
        assertEquals(11, response.items().size());
        assertEquals(6, response.categories().size());

        Map<String, Long> counts = response.categories().stream()
                .collect(Collectors.toMap(SiteCategoryResponse::key, SiteCategoryResponse::count));
        assertEquals(11L, counts.get("all"));
        assertEquals(1L, counts.get("cloud"));
        assertEquals(1L, counts.get("ai"));
        assertEquals(4L, counts.get("tools"));
        assertEquals(3L, counts.get("portal"));
        assertEquals(2L, counts.get("service"));
    }

    @Test
    void filtersByCategoryAndKeepsAllCategoryCountsForQuery() {
        SiteListResponse response = service.listSites("  ", "TOOLS");

        assertEquals(4, response.total());
        assertTrue(response.items().stream().allMatch(item -> "tools".equals(item.category())));
        assertEquals(11L, categoryCount(response, "all"));
        assertEquals(4L, categoryCount(response, "tools"));
    }

    @Test
    void searchesNameDomainDescriptionAndReturnsMatchingCategoryCounts() {
        SiteListResponse byDomain = service.listSites("OPENLIST", null);
        assertEquals(1, byDomain.total());
        assertEquals("openlist", byDomain.items().get(0).id());
        assertEquals(1L, categoryCount(byDomain, "cloud"));
        assertEquals(0L, categoryCount(byDomain, "ai"));
        assertEquals(0L, categoryCount(byDomain, "tools"));

        SiteListResponse byDescription = service.listSites("审批", "tools");
        assertEquals(2, byDescription.total());
        assertTrue(byDescription.items().stream().allMatch(item -> item.description().contains("审批")));

        SiteListResponse byLabel = service.listSites("系统服务", "service");
        assertEquals(2, byLabel.total());
        assertTrue(byLabel.items().stream().allMatch(item -> "service".equals(item.category())));
    }

    @Test
    void returnsEmptyListWithZeroCategoryCountsWhenNothingMatches() {
        SiteListResponse response = service.listSites("不存在的站点关键词", null);

        assertTrue(response.items().isEmpty());
        assertEquals(0, response.total());
        assertTrue(response.categories().stream().allMatch(cat -> cat.count() == 0));
    }

    @Test
    void rejectsUnknownCategory() {
        BusinessException ex = assertThrows(BusinessException.class, () -> service.listSites(null, "unknown"));
        assertEquals(ErrorCode.BAD_REQUEST, ex.getErrorCode());
        assertTrue(ex.getMessage().contains("unknown"));
    }

    @Test
    void exposesIconAndUrlForFrontendCards() {
        SiteListResponse response = service.listSites("知光", null);
        SiteItemResponse item = response.items().get(0);
        assertEquals("web", item.id());
        assertEquals("https://web.chenmilin.xyz", item.url());
        assertEquals("current", item.status());
        assertFalse(response.categories().stream().anyMatch(cat -> cat.icon() == null || cat.icon().isBlank()));
    }

    private long categoryCount(SiteListResponse response, String key) {
        return response.categories().stream().filter(cat -> cat.key().equals(key)).findFirst()
                .map(SiteCategoryResponse::count).orElse(-1L);
    }
}
