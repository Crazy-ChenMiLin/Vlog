package com.tongji.market;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.common.id.IdService;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.entity.KnowPost;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.storage.OssStorageService;
import com.tongji.user.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@Tag("unit")
class MarketServiceTest {
    private final MarketRepository market = mock(MarketRepository.class);
    private final NowpayMarketClient nowpay = mock(NowpayMarketClient.class);
    private final IdService ids = mock(IdService.class);
    private final PlatformTransactionManager transaction = mock(PlatformTransactionManager.class);
    private final MarketProperties properties = new MarketProperties();
    private final ApprovalGatewayClient approvals = mock(ApprovalGatewayClient.class);
    private final KnowPostMapper posts = mock(KnowPostMapper.class);
    private final KnowPostService publications = mock(KnowPostService.class);
    private final OssStorageService storage = mock(OssStorageService.class);
    private final MarketService service = new MarketService(market, properties, approvals,
            nowpay, posts, publications, mock(UserMapper.class), storage, ids,
            new ObjectMapper(), mock(OutboxMapper.class), transaction);
    private final LocalDateTime created = LocalDateTime.of(2020, 1, 1, 9, 0);
    private final MarketRepository.Order pending = order("PENDING_PAYMENT", null);
    private final MarketRepository.Listing listing = new MarketRepository.Listing(3, 4, 8, "np_d_123", "sku",
            990L, 5, "ON_SALE", created);

    @BeforeEach
    void originalOrder() {
        when(market.findOrder("10", false)).thenReturn(pending);
    }

    @Test
    void confirmationChecksTradeAndBuyerEntitlementInOneFulfillmentTransaction() {
        MarketRepository.Order paid = order("PAID", "trade-10");
        when(market.findOrder("10", false)).thenReturn(pending, paid, paid);
        when(market.findOrder("10", true)).thenReturn(pending);
        when(market.listing(3, false)).thenReturn(listing);
        when(nowpay.query(pending)).thenReturn(new NowpayMarketClient.PurchaseResult("SUCCESS", "trade-10"));
        when(nowpay.accessDecision("np_d_123", 7)).thenReturn("ALLOW");
        when(ids.nextId()).thenReturn(11L);
        var status = new SimpleTransactionStatus();
        when(transaction.getTransaction(any())).thenReturn(status);

        assertThat(service.refresh("10", 7).hasEntitlement()).isTrue();
        assertThat(service.refresh("10", 7).hasEntitlement()).isTrue();

        var inOrder = inOrder(nowpay, transaction, market);
        inOrder.verify(nowpay).query(pending);
        inOrder.verify(nowpay).accessDecision("np_d_123", 7);
        inOrder.verify(transaction).getTransaction(any());
        inOrder.verify(market).markPaid(10, "trade-10");
        inOrder.verify(market).grant(11, 4, pending);
        inOrder.verify(transaction).commit(status);
        verify(market, times(1)).grant(11, 4, pending);
    }

    @Test
    void expiredLinkWithUnknownTradeStaysPendingAndDoesNotReleaseTheReservation() {
        when(nowpay.query(pending)).thenReturn(new NowpayMarketClient.PurchaseResult("UNKNOWN", null));

        var result = service.refresh("10", 7);

        assertThat(result.status()).isEqualTo("PENDING_PAYMENT");
        assertThat(result.purchaseUrl()).isNull();
        assertThat(result.hasEntitlement()).isFalse();
        verifyNoInteractions(transaction);
        verify(nowpay, never()).accessDecision(anyString(), anyLong());
    }

    @Test
    void anotherBuyerCannotReadOrRefreshTheOrder() {
        assertThatThrownBy(() -> service.readOrder("10", 9)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("404");
        assertThatThrownBy(() -> service.refresh("10", 9)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("404");
        verifyNoInteractions(nowpay, transaction);
    }

    @Test
    void authorCanPublishAndSaveAValidatedApplicationInTheSameTransaction() {
        enableApplications();
        var state = new SimpleTransactionStatus();
        when(transaction.getTransaction(any())).thenReturn(state);
        String key = "private/posts/4/content/00000000-0000-4000-8000-000000000000.md";
        KnowPost draft = KnowPost.builder().id(4L).creatorId(8L).status("draft").visible("public")
                .title("知文").contentObjectKey(key).build();
        when(posts.findById(4L)).thenReturn(draft);
        when(posts.findByIdForUpdate(4L)).thenReturn(draft);
        var unlisted = new MarketRepository.Listing(3, 4, 8, null, null, null, null, "UNLISTED", created);
        when(market.listingForPost(4)).thenReturn(unlisted);
        when(market.listing(3, true)).thenReturn(unlisted);
        when(ids.nextId()).thenReturn(21L, 22L);
        String attachment = "https://oss.example/posts/4/sale-attachments/test.txt";
        when(market.application(21)).thenReturn(new MarketRepository.Application(
                21, 3, 990, 5, "知识整理与写作成本", attachment, null,
                "PENDING_NOTIFY", null, null, key));

        var response = service.publishAndApply(4, 8, new MarketApplyRequest(990L, 5, "  知识整理与写作成本 ", attachment));

        assertThat(response.status()).isEqualTo("PENDING_NOTIFY");
        var sequence = inOrder(storage, transaction, publications, market);
        sequence.verify(storage).verifySaleAttachment(4, attachment);
        sequence.verify(transaction).getTransaction(any());
        sequence.verify(publications).publish(8, 4);
        sequence.verify(market).insertApplication(eq(21L), eq(3L),
                eq(new MarketApplyRequest(990L, 5, "知识整理与写作成本", attachment)),
                argThat(value -> value.contains("\"apply_reason\":\"知识整理与写作成本\"")
                        && value.contains("\"attachment_url\":\"" + attachment + "\"")), eq(key));
        sequence.verify(market).appendLog(22, 3, "APPLY_LINE", 21, "APPLY_SUBMITTED", null,
                "PENDING_NOTIFY", "USER", 8L, null);
        sequence.verify(transaction).commit(state);
    }

    @Test
    void outOfRangePriceAndBlankReasonNeverPublishTheDraft() {
        enableApplications();
        assertThatThrownBy(() -> service.publishAndApply(4, 8, new MarketApplyRequest(99L, null, "清晰完整的理由", "https://example.test/a")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("售价");
        assertThatThrownBy(() -> service.publishAndApply(4, 8, new MarketApplyRequest(990L, null, "  ", "https://example.test/a")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("理由");
        verifyNoInteractions(publications, transaction);
    }

    private void enableApplications() {
        properties.setEnabled(true);
        properties.setFrontendBaseUrl("https://app.example");
        when(approvals.isConfigured()).thenReturn(true);
        when(storage.privateContentEnabled()).thenReturn(true);
    }

    private MarketRepository.Order order(String status, String tradeNo) {
        return new MarketRepository.Order(10, "10", 3, 7, 8, "np_d_123", "sku", 990, status,
                "alipays://sample", "https://example.test/qr", null, null, tradeNo, created.plusMinutes(30),
                tradeNo == null ? null : created, created);
    }
}
