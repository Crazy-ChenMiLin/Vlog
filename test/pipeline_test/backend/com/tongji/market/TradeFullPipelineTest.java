package com.tongji.market;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.auth.config.AuthConfiguration;
import com.tongji.auth.config.AuthProperties;
import com.tongji.auth.config.SecurityConfig;
import com.tongji.auth.tokenservice.JwtService;
import com.tongji.cache.config.CacheConfig;
import com.tongji.cache.config.CacheProperties;
import com.tongji.cache.hotkey.HotKeyDetector;
import com.tongji.common.id.IdService;
import com.tongji.common.web.GlobalExceptionHandler;
import com.tongji.counter.service.CounterReadService;
import com.tongji.counter.service.CounterWriteService;
import com.tongji.counter.service.UserCounterService;
import com.tongji.knowpost.api.KnowPostController;
import com.tongji.knowpost.id.SnowflakeIdGenerator;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.service.impl.KnowPostFeedServiceImpl;
import com.tongji.knowpost.service.impl.KnowPostServiceImpl;
import com.tongji.llm.searchService.RagIndexService;
import com.tongji.payment.VibePayService;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.storage.OssStorageService;
import com.tongji.storage.api.StorageController;
import com.tongji.storage.config.OssProperties;
import com.tongji.user.domain.User;
import com.tongji.user.mapper.UserMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.ai.vectorstore.elasticsearch.autoconfigure.ElasticsearchVectorStoreAutoConfiguration;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.autoconfigure.data.elasticsearch.ElasticsearchDataAutoConfiguration;
import org.springframework.boot.autoconfigure.data.neo4j.Neo4jDataAutoConfiguration;
import org.springframework.boot.autoconfigure.data.redis.RedisAutoConfiguration;
import org.springframework.boot.autoconfigure.elasticsearch.ElasticsearchClientAutoConfiguration;
import org.springframework.boot.autoconfigure.kafka.KafkaAutoConfiguration;
import org.springframework.boot.autoconfigure.mail.MailSenderAutoConfiguration;
import org.springframework.boot.autoconfigure.neo4j.Neo4jAutoConfiguration;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Tag("pipeline")
@ActiveProfiles("test")
@AutoConfigureMockMvc
@SpringBootTest(
        classes = TradeFullPipelineTest.PipelineApp.class,
        properties = {
                "spring.datasource.url=${PIPELINE_DB_URL:jdbc:mysql://127.0.0.1:3306/zhiguang_auth_test?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&useSSL=false&allowPublicKeyRetrieval=true}",
                "spring.datasource.username=${PIPELINE_DB_USERNAME:zhiguang_ai_test}",
                "spring.datasource.password=${PIPELINE_DB_PASSWORD:}",
                "spring.datasource.driver-class-name=com.mysql.cj.jdbc.Driver",
                "spring.ai.model.chat=none",
                "spring.ai.model.embedding=none",
                "spring.ai.vectorstore.elasticsearch.initialize-schema=false",
                "market.enabled=true",
                "market.listing-status-enabled=true",
                "market.min-price-fen=100",
                "market.max-price-fen=100000",
                "market.approval-gateway-url=https://approval.mock.local",
                "market.approval-template-slug=zhiguang-market",
                "market.approval-submit-key=pipeline-submit-key",
                "market.approval-callback-secret=pipeline-callback-secret",
                "market.frontend-base-url=https://web.chenmilin.xyz"
        }
)
class TradeFullPipelineTest {

    private static final String CALLBACK_SECRET = "pipeline-callback-secret";
    private static final String TEMPLATE_SLUG = "zhiguang-market";

    @SpringBootConfiguration
    @EnableAutoConfiguration(exclude = {
            RedisAutoConfiguration.class,
            KafkaAutoConfiguration.class,
            Neo4jAutoConfiguration.class,
            Neo4jDataAutoConfiguration.class,
            ElasticsearchClientAutoConfiguration.class,
            ElasticsearchDataAutoConfiguration.class,
            ElasticsearchVectorStoreAutoConfiguration.class,
            MailSenderAutoConfiguration.class
    })
    @MapperScan(basePackageClasses = {KnowPostMapper.class, UserMapper.class, OutboxMapper.class})
    @Import({
            AuthConfiguration.class,
            AuthProperties.class,
            SecurityConfig.class,
            JwtService.class,
            GlobalExceptionHandler.class,
            SnowflakeIdGenerator.class,
            IdService.class,
            CacheConfig.class,
            CacheProperties.class,
            OssProperties.class,
            KnowPostController.class,
            KnowPostServiceImpl.class,
            KnowPostFeedServiceImpl.class,
            StorageController.class,
            MarketController.class,
            MarketService.class,
            MarketRepository.class,
            MarketReadPolicy.class,
            MarketProperties.class,
            ApprovalGatewayClient.class,
            NowpayMarketClient.class
    })
    static class PipelineApp {
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private UserMapper userMapper;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private JdbcClient jdbc;

    @SpyBean
    private ApprovalGatewayClient approvalGateway;
    @MockBean
    private NowpayMarketClient nowpayClient;
    @MockBean
    private OssStorageService ossStorageService;
    @MockBean
    private VibePayService vibePayService;
    @MockBean
    private StringRedisTemplate stringRedisTemplate;
    @MockBean
    private CounterReadService counterReadService;
    @MockBean
    private CounterWriteService counterWriteService;
    @MockBean
    private UserCounterService userCounterService;
    @MockBean
    private RagIndexService ragIndexService;
    @MockBean
    private HotKeyDetector hotKeyDetector;

    private final List<Long> createdPostIds = new ArrayList<>();
    private final List<Long> createdUserIds = new ArrayList<>();

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUpInfraStubs() {
        ValueOperations<String, String> valueOps = mock(ValueOperations.class);
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.get(anyString())).thenReturn(null);
        when(counterReadService.getCounts(anyString(), anyString(), any())).thenReturn(Map.of("like", 0L, "fav", 0L));
        when(hotKeyDetector.ttlForPublic(anyInt(), anyString())).thenReturn(60);

        when(ossStorageService.privateContentEnabled()).thenReturn(true);
        when(ossStorageService.generatePresignedPutUrl(anyString(), anyString(), anyInt()))
                .thenAnswer(inv -> "https://mock-oss.local/put/" + inv.getArgument(0));
        when(ossStorageService.publicUrl(anyString()))
                .thenAnswer(inv -> "https://mock-oss.local/public/" + inv.getArgument(0));
        when(ossStorageService.marketReadinessIssue(anyLong(), anyString())).thenReturn(null);
        when(ossStorageService.signPrivateContent(anyString()))
                .thenAnswer(inv -> "https://mock-oss.local/signed/" + inv.getArgument(0));
    }

    @AfterEach
    void cleanUpTestRows() {
        for (Long postId : createdPostIds) {
            jdbc.sql("DELETE FROM post_entitlement WHERE post_id = ?").param(postId).update();
            jdbc.sql("""
                    DELETE FROM market_listing_log_line
                     WHERE listing_id IN (SELECT id FROM market_listing WHERE post_id = ?)
                    """).param(postId).update();
            jdbc.sql("""
                    DELETE FROM market_listing_order_line
                     WHERE listing_id IN (SELECT id FROM market_listing WHERE post_id = ?)
                    """).param(postId).update();
            jdbc.sql("""
                    DELETE FROM market_listing_apply_line
                     WHERE listing_id IN (SELECT id FROM market_listing WHERE post_id = ?)
                    """).param(postId).update();
            jdbc.sql("DELETE FROM market_listing WHERE post_id = ?").param(postId).update();
            jdbc.sql("DELETE FROM outbox WHERE aggregate_id = ?").param(postId).update();
            jdbc.sql("DELETE FROM know_posts WHERE id = ?").param(postId).update();
        }
        createdPostIds.clear();
        for (Long userId : createdUserIds) {
            jdbc.sql("DELETE FROM users WHERE id = ?").param(userId).update();
        }
        createdUserIds.clear();
    }

    @Test
    void fullTradePipelineFromPublishToEntitlementUnlockAndOffSaleRetention() throws Exception {
        User seller = createTestUser("作者测试号");
        User buyer = createTestUser("买家测试号");
        User stranger = createTestUser("路人测试号");
        String sellerToken = jwtService.issueTokenPair(seller).accessToken();
        String buyerToken = jwtService.issueTokenPair(buyer).accessToken();
        String strangerToken = jwtService.issueTokenPair(stranger).accessToken();

        // 1. Create draft -> presign private content -> confirm content -> update metadata -> publish
        String draftJson = mockMvc.perform(post("/api/v1/knowposts/drafts")
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String postIdStr = objectMapper.readTree(draftJson).path("id").asText();
        long postId = Long.parseLong(postIdStr);
        createdPostIds.add(postId);

        String contentPresign = mockMvc.perform(post("/api/v1/storage/presign")
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"scene":"knowpost_content","postId":"%s","contentType":"text/markdown","ext":".md"}
                                """.formatted(postIdStr)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String contentObjectKey = objectMapper.readTree(contentPresign).path("objectKey").asText();
        assertThat(contentObjectKey).startsWith("private/posts/" + postIdStr + "/content/");

        mockMvc.perform(post("/api/v1/knowposts/{id}/content/confirm", postIdStr)
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"objectKey":"%s","etag":"etag-pipeline-1","size":256,"sha256":"%s"}
                                """.formatted(contentObjectKey, "a".repeat(64))))
                .andExpect(status().isNoContent());

        String postTitle = "全链路测试知文-" + UUID.randomUUID().toString().substring(0, 8);
        mockMvc.perform(patch("/api/v1/knowposts/{id}", postIdStr)
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "title", postTitle,
                                "tags", List.of("全链路"),
                                "visible", "public",
                                "isTop", false,
                                "description", "全链路集成测试正文摘要"
                        ))))
                .andExpect(status().isNoContent());

        mockMvc.perform(post("/api/v1/knowposts/{id}/publish", postIdStr)
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/v1/market/my-works")
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.postId=='" + postIdStr + "')].canApply").value(org.hamcrest.Matchers.hasItem(true)));

        // 2. Upload sale attachment -> submit application -> verify rejected webhook -> resubmit -> verify approved webhook
        String attachmentPresign = mockMvc.perform(post("/api/v1/storage/presign")
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"scene":"knowpost_sale_attachment","postId":"%s","contentType":"application/octet-stream","ext":".pdf"}
                                """.formatted(postIdStr)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String attachmentUrl = objectMapper.readTree(attachmentPresign).path("publicUrl").asText();

        String firstApprovalId = UUID.randomUUID().toString();
        String secondApprovalId = UUID.randomUUID().toString();
        doReturn(firstApprovalId, secondApprovalId).when(approvalGateway).submit(anyString());

        String firstApplyResp = mockMvc.perform(post("/api/v1/knowposts/{postId}/apply-lines", postIdStr)
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "requestedPriceFen", 1590,
                                "requestedTotalStock", 5,
                                "applyReason", "首次提交全链路收费申请测试理由",
                                "attachmentUrl", attachmentUrl
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_APPROVAL"))
                .andReturn().getResponse().getContentAsString();
        String firstApplyId = objectMapper.readTree(firstApplyResp).path("id").asText();

        mockMvc.perform(get("/api/v1/market/my-applications/pending-count")
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(1));

        // Bad HMAC signature must be rejected with 401
        String rejectBody = objectMapper.writeValueAsString(Map.of(
                "event", "approval.completed",
                "event_id", UUID.randomUUID().toString(),
                "template_slug", TEMPLATE_SLUG,
                "external_id", firstApplyId,
                "approval_id", firstApprovalId,
                "status", "rejected",
                "applicant", Map.of("id", String.valueOf(seller.getId())),
                "decision_fields", Map.of("rejectReason", "目录截图不完整")
        ));
        String ts = String.valueOf(Instant.now().getEpochSecond());
        mockMvc.perform(post("/api/v1/webhooks/approval-gateway")
                        .header("X-Approval-Timestamp", ts)
                        .header("X-Approval-Signature", "0".repeat(64))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(rejectBody))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/webhooks/approval-gateway")
                        .header("X-Approval-Timestamp", ts)
                        .header("X-Approval-Signature", signCallback(ts, rejectBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(rejectBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.received").value(true))
                .andExpect(jsonPath("$.duplicate").value(false));

        // Resubmit application with updated price 1990
        String secondApplyResp = mockMvc.perform(post("/api/v1/knowposts/{postId}/apply-lines", postIdStr)
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "requestedPriceFen", 1990,
                                "requestedTotalStock", 5,
                                "applyReason", "补充完整附件后重新提交收费申请",
                                "attachmentUrl", attachmentUrl
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_APPROVAL"))
                .andReturn().getResponse().getContentAsString();
        JsonNode secondApplyNode = objectMapper.readTree(secondApplyResp);
        String secondApplyId = secondApplyNode.path("id").asText();
        String listingId = secondApplyNode.path("listingId").asText();

        String productId = "np_pipeline_" + postIdStr;
        String skuId = "sku_pipeline_1990";
        when(nowpayClient.verifyProduct(productId, 1990L, null))
                .thenReturn(new NowpayMarketClient.VerifiedProduct(skuId, null));
        when(nowpayClient.verifyProduct(productId, 1990L, skuId))
                .thenReturn(new NowpayMarketClient.VerifiedProduct(skuId, null));

        String approveBody = objectMapper.writeValueAsString(Map.of(
                "event", "approval.completed",
                "event_id", UUID.randomUUID().toString(),
                "template_slug", TEMPLATE_SLUG,
                "external_id", secondApplyId,
                "approval_id", secondApprovalId,
                "status", "approved",
                "applicant", Map.of("id", String.valueOf(seller.getId())),
                "decision_fields", Map.of("nowpayProductId", productId)
        ));
        String approveTs = String.valueOf(Instant.now().getEpochSecond());
        String approveSig = signCallback(approveTs, approveBody);

        mockMvc.perform(post("/api/v1/webhooks/approval-gateway")
                        .header("X-Approval-Timestamp", approveTs)
                        .header("X-Approval-Signature", approveSig)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(approveBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.received").value(true))
                .andExpect(jsonPath("$.duplicate").value(false));

        // Duplicate webhook delivery must be idempotent
        mockMvc.perform(post("/api/v1/webhooks/approval-gateway")
                        .header("X-Approval-Timestamp", approveTs)
                        .header("X-Approval-Signature", approveSig)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(approveBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.duplicate").value(true));

        mockMvc.perform(get("/api/v1/market/my-applications")
                        .header("Authorization", "Bearer " + sellerToken)
                        .param("approvalStatus", "APPROVED")
                        .param("listingStatus", "ON_SALE")
                        .param("keyword", postTitle))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].approvalStatusLabel").value("已通过"))
                .andExpect(jsonPath("$.items[0].listingStatusLabel").value("在售"));

        // 3. Buyer sees locked post -> seller cannot buy -> buyer creates order
        mockMvc.perform(get("/api/v1/knowposts/detail/{id}", postIdStr)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.paid").value(true))
                .andExpect(jsonPath("$.canRead").value(false))
                .andExpect(jsonPath("$.hasEntitlement").value(false))
                .andExpect(jsonPath("$.contentUrl").isEmpty())
                .andExpect(jsonPath("$.listing.status").value("ON_SALE"));

        mockMvc.perform(post("/api/v1/market/listings/{listingId}/order-lines", listingId)
                        .header("Authorization", "Bearer " + sellerToken))
                .andExpect(status().isForbidden());

        when(nowpayClient.accessDecision(productId, buyer.getId())).thenReturn("PURCHASE_REQUIRED");
        when(nowpayClient.create(any())).thenReturn(new NowpayMarketClient.PurchaseLink(
                "https://qr.alipay.com/bax-pipeline-pay",
                "https://qr.alipay.com/bax-pipeline-qr",
                "link-pipeline-1",
                LocalDateTime.now(ZoneOffset.UTC).plusMinutes(15)
        ));

        String orderResp = mockMvc.perform(post("/api/v1/market/listings/{listingId}/order-lines", listingId)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_PAYMENT"))
                .andExpect(jsonPath("$.hasEntitlement").value(false))
                .andExpect(jsonPath("$.purchaseUrl").value("https://qr.alipay.com/bax-pipeline-pay"))
                .andReturn().getResponse().getContentAsString();
        String orderNo = objectMapper.readTree(orderResp).path("orderNo").asText();

        mockMvc.perform(get("/api/v1/market/my-orders")
                        .header("Authorization", "Bearer " + buyerToken)
                        .param("status", "PENDING_PAYMENT")
                        .param("keyword", orderNo))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].orderNo").value(orderNo));

        // Stranger cannot read or refresh buyer's order
        mockMvc.perform(get("/api/v1/market/order-lines/{orderNo}", orderNo)
                        .header("Authorization", "Bearer " + strangerToken))
                .andExpect(status().isNotFound());

        // 4. Refresh while unpaid stays pending -> refresh after payment succeeds and unlocks permanent access
        when(nowpayClient.query(any())).thenReturn(new NowpayMarketClient.PurchaseResult("WAIT_BUYER_PAY", null));
        mockMvc.perform(post("/api/v1/market/order-lines/{orderNo}/refresh", orderNo)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_PAYMENT"))
                .andExpect(jsonPath("$.hasEntitlement").value(false));

        String tradeNo = "20261207220014" + postIdStr.substring(Math.max(0, postIdStr.length() - 8));
        when(nowpayClient.query(any())).thenReturn(new NowpayMarketClient.PurchaseResult("SUCCESS", tradeNo));
        when(nowpayClient.accessDecision(productId, buyer.getId())).thenReturn("ALLOW");

        mockMvc.perform(post("/api/v1/market/order-lines/{orderNo}/refresh", orderNo)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PAID"))
                .andExpect(jsonPath("$.hasEntitlement").value(true))
                .andExpect(jsonPath("$.alipayTradeNo").value(tradeNo));

        mockMvc.perform(get("/api/v1/market/my-orders")
                        .header("Authorization", "Bearer " + buyerToken)
                        .param("status", "PAID")
                        .param("keyword", postTitle))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].hasEntitlement").value(true));

        mockMvc.perform(get("/api/v1/knowposts/detail/{id}", postIdStr)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canRead").value(true))
                .andExpect(jsonPath("$.hasEntitlement").value(true))
                .andExpect(jsonPath("$.contentUrl").value("https://mock-oss.local/signed/" + contentObjectKey));

        // 5. Seller switches listing OFF_SALE -> buyer keeps permanent entitlement, stranger still locked
        mockMvc.perform(patch("/api/v1/market/listings/{listingId}/status", listingId)
                        .header("Authorization", "Bearer " + sellerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"status":"OFF_SALE"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("OFF_SALE"));

        mockMvc.perform(get("/api/v1/knowposts/detail/{id}", postIdStr)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canRead").value(true))
                .andExpect(jsonPath("$.hasEntitlement").value(true));

        mockMvc.perform(get("/api/v1/knowposts/detail/{id}", postIdStr)
                        .header("Authorization", "Bearer " + strangerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.canRead").value(false))
                .andExpect(jsonPath("$.contentUrl").isEmpty());

        // 6. Verify audit log transitions persisted in zhiguang_auth_test
        List<String> events = jdbc.sql("""
                        SELECT event FROM market_listing_log_line
                         WHERE listing_id = ?
                         ORDER BY id
                        """)
                .param(Long.parseLong(listingId))
                .query(String.class)
                .list();
        assertThat(events).containsSubsequence(
                "LISTING_CREATED",
                "APPLY_SUBMITTED",
                "APPROVAL_REJECTED",
                "APPLY_SUBMITTED",
                "APPROVAL_APPROVED",
                "LISTING_ACTIVATED",
                "ORDER_CREATED",
                "ORDER_PAID",
                "LISTING_STATUS_CHANGED"
        );
    }

    private User createTestUser(String nicknamePrefix) {
        String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        Instant now = Instant.now();
        User user = User.builder()
                .email("pipe-" + suffix + "@test.local")
                .nickname(nicknamePrefix + "-" + suffix.substring(0, 4))
                .tagsJson("[]")
                .createdAt(now)
                .updatedAt(now)
                .build();
        userMapper.insert(user);
        createdUserIds.add(user.getId());
        return user;
    }

    private static String signCallback(String timestamp, String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(CALLBACK_SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        mac.update((timestamp + ".").getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
    }
}
