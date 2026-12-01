package com.tongji.market;

import com.alipay.api.AlipayApiException;
import com.alipay.api.AlipayRequest;
import com.alipay.api.AlipayResponse;
import com.alipay.api.request.AlipayAipayNowpaydirectChargeQueryRequest;
import com.alipay.api.request.AlipayAipayNowpaydirectPurchaseConsultRequest;
import com.alipay.api.request.AlipayAipayNowpaydirectPurchaseCreateRequest;
import com.alipay.api.request.AlipayAipayNowpaydirectPurchaseQueryRequest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.tongji.payment.VibePayService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;

@Component
@RequiredArgsConstructor
class NowpayMarketClient {
    private static final DateTimeFormatter EXPIRY_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final ZoneId NOWPAY_ZONE = ZoneId.of("Asia/Shanghai");

    private final ObjectMapper json;
    private final VibePayService vipPayment;

    record PurchaseLink(String url, String qrCode, String linkId, LocalDateTime expiresAt) {}
    record PurchaseResult(String status, String tradeNo) {}
    record VerifiedProduct(String skuId, String error) {}

    VerifiedProduct verifyProduct(String productId, long priceFen, String expectedSku) {
        if (vipPayment.isVipProduct(productId)) return new VerifiedProduct(null, "会员商品不能用于单篇销售");
        var request = new AlipayAipayNowpaydirectChargeQueryRequest();
        request.setBizContent(json.createObjectNode().put("out_product_id", productId).toString());
        JsonNode result;
        try {
            result = execute(request);
        } catch (NowpayFailure failure) {
            if ("NOW_PAY_BINDING_INVALID".equals(failure.subCode) || "NOW_PAY_PRODUCT_NOT_FOUND".equals(failure.subCode)) {
                return new VerifiedProduct(null, "即刻收商品不存在或不属于当前商户");
            }
            throw failure;
        }
        if (!"ENABLED".equals(result.path("capability_status").asText())) {
            return new VerifiedProduct(null, "即刻收商品未开售");
        }
        if (!"ONE_TIME".equals(result.path("billing_mode").asText())) {
            return new VerifiedProduct(null, "即刻收商品必须使用永久买断");
        }
        String skuId = null;
        for (JsonNode option : result.path("charging_options")) {
            String candidate = option.path("sku_id").asText();
            if (candidate.isBlank() || (expectedSku != null && !expectedSku.equals(candidate))) continue;
            if (new BigDecimal(option.path("price").asText("0")).movePointRight(2)
                    .compareTo(BigDecimal.valueOf(priceFen)) != 0) continue;
            if (skuId != null) return new VerifiedProduct(null, "多个即刻收档位与申请价格相同，请保留一个档位");
            skuId = candidate;
        }
        return skuId == null ? new VerifiedProduct(null, "即刻收档位或价格与知文售价不符")
                : new VerifiedProduct(skuId, null);
    }

    PurchaseLink create(MarketRepository.Order order) {
        var request = new AlipayAipayNowpaydirectPurchaseCreateRequest();
        ObjectNode biz = orderFields(order);
        if (order.callbackUrl() != null) biz.put("callback_url", order.callbackUrl());
        request.setBizContent(biz.toString());
        JsonNode result = execute(request);
        try {
            String url = result.path("purchase_url").asText();
            String qr = result.path("purchase_qr_code").asText();
            if (!(url.startsWith("alipays://") || url.startsWith("https://")) || !qr.startsWith("https://")) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "即刻收购买入口不完整");
            }
            LocalDateTime expiry = LocalDateTime.parse(result.path("expire_time").asText(), EXPIRY_FORMAT)
                    .atZone(NOWPAY_ZONE).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
            return new PurchaseLink(url, qr, result.path("purchase_link_id").asText(null), expiry);
        } catch (DateTimeParseException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "即刻收购买入口有效期无效", e);
        }
    }

    PurchaseResult query(MarketRepository.Order order) {
        var request = new AlipayAipayNowpaydirectPurchaseQueryRequest();
        ObjectNode biz = orderFields(order);
        if (order.purchaseLinkId() != null) biz.put("purchase_link_id", order.purchaseLinkId());
        request.setBizContent(biz.toString());
        JsonNode result = execute(request);
        return new PurchaseResult(result.path("purchase_status").asText(), result.path("trade_no").asText(null));
    }

    String accessDecision(String productId, long buyerId) {
        var request = new AlipayAipayNowpaydirectPurchaseConsultRequest();
        request.setBizContent(json.createObjectNode().put("out_product_id", productId)
                .put("external_buyer_id", Long.toString(buyerId)).toString());
        return execute(request).path("decision").asText();
    }

    private ObjectNode orderFields(MarketRepository.Order order) {
        return json.createObjectNode().put("out_product_id", order.nowpayProductId())
                .put("external_buyer_id", Long.toString(order.buyerId()))
                .put("out_request_no", order.orderNo()).put("sku_id", order.nowpaySkuId());
    }

    private <T extends AlipayResponse> JsonNode execute(AlipayRequest<T> request) {
        try {
            T response = vipPayment.client().execute(request);
            if (!response.isSuccess()) throw new NowpayFailure(response.getSubCode());
            JsonNode result = json.readTree(response.getBody()).path(request.getApiMethodName().replace('.', '_') + "_response");
            if (!"10000".equals(result.path("code").asText())) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "即刻收返回数据无效");
            }
            return result;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (AlipayApiException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "即刻收接口调用失败", e);
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "即刻收响应处理失败", e);
        }
    }

    private static class NowpayFailure extends ResponseStatusException {
        final String subCode;

        NowpayFailure(String subCode) {
            super(HttpStatus.BAD_GATEWAY, "即刻收请求未成功");
            this.subCode = subCode;
        }
    }
}
