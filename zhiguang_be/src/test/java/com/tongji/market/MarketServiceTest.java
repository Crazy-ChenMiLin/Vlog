package com.tongji.market;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.common.id.IdService;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.storage.OssStorageService;
import com.tongji.user.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class MarketServiceTest {
    private final MarketRepository market = mock(MarketRepository.class);
    private final NowpayMarketClient nowpay = mock(NowpayMarketClient.class);
    private final IdService ids = mock(IdService.class);
    private final PlatformTransactionManager transaction = mock(PlatformTransactionManager.class);
    private final MarketService service = new MarketService(market, new MarketProperties(), mock(ApprovalGatewayClient.class),
            nowpay, mock(KnowPostMapper.class), mock(UserMapper.class), mock(OssStorageService.class), ids,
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

    private MarketRepository.Order order(String status, String tradeNo) {
        return new MarketRepository.Order(10, "10", 3, 7, 8, "np_d_123", "sku", 990, status,
                "alipays://sample", "https://example.test/qr", null, null, tradeNo, created.plusMinutes(30),
                tradeNo == null ? null : created, created);
    }
}
