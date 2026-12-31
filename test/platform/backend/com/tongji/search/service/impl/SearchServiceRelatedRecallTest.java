package com.tongji.search.service.impl;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.elasticsearch.core.SearchRequest;
import co.elastic.clients.elasticsearch.core.SearchResponse;
import co.elastic.clients.transport.ElasticsearchTransport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

@Tag("unit")
@ExtendWith(MockitoExtension.class)
class SearchServiceRelatedRecallTest {
    @Mock
    private ElasticsearchTransport transport;
    private SearchServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new SearchServiceImpl(new ElasticsearchClient(transport), null, null);
    }

    @Test
    void capsRecallAndSelectsOnlyPublishedPostIds() {
        SearchResponse<Map<String, Object>> response = SearchResponse.of(result -> result
                .took(1).timedOut(false).shards(s -> s.total(1).failed(0).successful(1))
                .hits(h -> h.hits(hit -> hit.index("zhiguang_content_index").id("2").source(Map.of("content_id", 2L)))));
        doReturn(CompletableFuture.completedFuture(response))
                .when(transport).performRequestAsync(any(), any(), isNull());

        assertThat(service.listPublishedIdsByTags(List.of("Java"), 1L, 100).join()).containsExactly(2L);
        var request = ArgumentCaptor.forClass(SearchRequest.class);
        verify(transport).performRequestAsync(request.capture(), any(), isNull());
        assertThat(request.getValue().size()).isEqualTo(80);
        assertThat(request.getValue().timeout()).isEqualTo("300ms");
        assertThat(request.getValue().source().filter().includes()).containsExactly("content_id");
        var query = request.getValue().query().bool();
        assertThat(query.filter().getFirst().term().value().stringValue()).isEqualTo("published");
        assertThat(query.filter().getLast().terms().terms().value().getFirst().stringValue()).isEqualTo("Java");
        assertThat(query.mustNot().getFirst().term().value().longValue()).isEqualTo(1L);
    }

    @Test
    void fallsBackWhenEsFailsOrExceedsItsDeadline() throws Exception {
        var stalledRequest = new CompletableFuture<>();
        doReturn(CompletableFuture.failedFuture(new IOException("ES unavailable")), stalledRequest)
                .when(transport).performRequestAsync(any(), any(), isNull());

        assertThat(service.listPublishedIdsByTags(List.of("Java"), 1L, 80).join()).isEmpty();
        assertThat(service.listPublishedIdsByTags(List.of("Java"), 1L, 80).get(1, TimeUnit.SECONDS)).isEmpty();
        assertThat(stalledRequest.isCancelled()).isTrue();
    }

    @Test
    void doesNotQueryEsWithoutTags() {
        assertThat(service.listPublishedIdsByTags(List.of(), 1L, 80).join()).isEmpty();
        verifyNoInteractions(transport);
    }
}
