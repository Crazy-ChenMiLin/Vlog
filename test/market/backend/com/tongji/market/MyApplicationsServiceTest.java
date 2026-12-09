package com.tongji.market;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.common.id.IdService;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.storage.OssStorageService;
import com.tongji.user.mapper.UserMapper;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@Tag("unit")
class MyApplicationsServiceTest {

    private final MarketRepository market = mock(MarketRepository.class);
    private final MarketService service = new MarketService(
            market,
            new MarketProperties(),
            mock(ApprovalGatewayClient.class),
            mock(NowpayMarketClient.class),
            mock(KnowPostMapper.class),
            mock(KnowPostService.class),
            mock(UserMapper.class),
            mock(OssStorageService.class),
            mock(IdService.class),
            new ObjectMapper(),
            mock(OutboxMapper.class),
            mock(PlatformTransactionManager.class));

    private final LocalDateTime now = LocalDateTime.of(2026, 12, 5, 9, 0);

    private MarketRepository.MyApplication row(String approval, String listing) {
        return new MarketRepository.MyApplication(1L, 2L, 3L, "调度算法",
                990L, 5, approval, null, listing, 1200L, now, now);
    }

    @Test
    void listsApplicationsWithBothStatusLabels() {
        when(market.listMyApplications(eq(7L), isNull(), isNull(), isNull(), anyInt(), anyInt()))
                .thenReturn(List.of(row("APPROVED", "ON_SALE")));
        when(market.countMyApplications(7L, null, null, null)).thenReturn(1L);

        var page = service.myApplications(7L, null, null, null, 1, 20);

        assertThat(page.total()).isEqualTo(1);
        assertThat(page.items()).singleElement().satisfies(item -> {
            assertThat(item.approvalStatus()).isEqualTo("APPROVED");
            assertThat(item.approvalStatusLabel()).isEqualTo("已通过");
            assertThat(item.listingStatus()).isEqualTo("ON_SALE");
            assertThat(item.listingStatusLabel()).isEqualTo("在售");
            assertThat(item.title()).isEqualTo("调度算法");
        });
    }

    @Test
    void passesFiltersAndPaginationDownToRepository() {
        when(market.listMyApplications(7L, "REJECTED", "OFF_SALE", "调度", 10, 20))
                .thenReturn(List.of(row("REJECTED", "OFF_SALE")));
        when(market.countMyApplications(7L, "REJECTED", "OFF_SALE", "调度")).thenReturn(11L);

        var page = service.myApplications(7L, " rejected ", "off_sale", " 调度 ", 3, 10);

        assertThat(page.page()).isEqualTo(3);
        assertThat(page.size()).isEqualTo(10);
        assertThat(page.items()).singleElement()
                .satisfies(item -> assertThat(item.approvalStatusLabel()).isEqualTo("已拒绝"));
    }

    @Test
    void myWorksMarksEligibilityAndLabels() {
        when(market.listMyWorks(7L)).thenReturn(List.of(
                new MarketRepository.MyWork(1L, "调度算法", "public", now, null, null, null, null, null, null, 0L, 0L),
                new MarketRepository.MyWork(2L, "RAG", "public", now, 9L, "UNLISTED", null, "PENDING_APPROVAL", null, 990L, 0L, 0L),
                new MarketRepository.MyWork(3L, "LRU", "public", now, 10L, "UNLISTED", null, "REJECTED", "价格过高", 1290L, 0L, 0L),
                new MarketRepository.MyWork(4L, "JVM", "public", now, 11L, "ON_SALE", 1500L, "APPROVED", null, 1500L, 3L, 4500L)));

        var works = service.myWorks(7L);

        assertThat(works).hasSize(4);
        assertThat(works.get(0).canApply()).isTrue();
        assertThat(works.get(0).approvalStatus()).isNull();
        assertThat(works.get(1).canApply()).isFalse();
        assertThat(works.get(1).approvalStatusLabel()).isEqualTo("审核中");
        assertThat(works.get(2).canApply()).isTrue();
        assertThat(works.get(2).rejectReason()).isEqualTo("价格过高");
        assertThat(works.get(3).listingStatusLabel()).isEqualTo("在售");
    }

    @Test
    void pendingCountSumsTwoPendingStates() {
        when(market.countMyApplications(7L, "PENDING_NOTIFY", null, null)).thenReturn(2L);
        when(market.countMyApplications(7L, "PENDING_APPROVAL", null, null)).thenReturn(3L);

        assertThat(service.pendingApplicationCount(7L)).isEqualTo(5);
    }

    @Test
    void rejectsUnknownStatus() {
        assertThatThrownBy(() -> service.myApplications(7L, "WHATEVER", null, null, 1, 20))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("approvalStatus");
    }

    @Test
    void clampsPaginationBounds() {
        when(market.listMyApplications(eq(7L), isNull(), isNull(), isNull(), eq(100), eq(0)))
                .thenReturn(List.of());
        when(market.countMyApplications(7L, null, null, null)).thenReturn(0L);

        var page = service.myApplications(7L, null, null, null, 0, 9999);

        assertThat(page.page()).isEqualTo(1);
        assertThat(page.size()).isEqualTo(100);
    }
}
