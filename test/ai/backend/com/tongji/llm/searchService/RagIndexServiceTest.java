package com.tongji.llm.searchService;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import com.tongji.common.exception.BusinessException;
import com.tongji.config.EsProperties;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.mapper.KnowPostMapper;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.beans.factory.ObjectProvider;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class RagIndexServiceTest {

    @Mock
    private VectorStore vectorStore;
    @Mock
    private KnowPostMapper knowPostMapper;
    @Mock
    private ElasticsearchClient elasticsearchClient;
    @Mock
    private KnowPostSchemaConfig schemaConfig;
    @Mock
    private ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider;

    @Test
    void deletePostFailsFastWhenIndexNameIsMissing() {
        lenient().when(schemaConfigProvider.getIfAvailable()).thenReturn(schemaConfig);
        lenient().when(schemaConfig.isCoverUrlAvailable()).thenReturn(true);
        EsProperties properties = new EsProperties();
        RagIndexService service = new RagIndexService(
                vectorStore, knowPostMapper, elasticsearchClient, properties,
                org.mockito.Mockito.mock(com.tongji.storage.OssStorageService.class),
                schemaConfigProvider);

        assertThatThrownBy(() -> service.deletePost(123L))
                .isInstanceOf(BusinessException.class)
                .hasMessage("未配置向量索引名称");

        verifyNoInteractions(elasticsearchClient);
    }

    @Test
    void reindexFallsBackToWithoutCoverQueryWhenSchemaConfigMissing() {
        @SuppressWarnings("unchecked")
        ObjectProvider<KnowPostSchemaConfig> emptyProvider = org.mockito.Mockito.mock(ObjectProvider.class);
        when(emptyProvider.getIfAvailable()).thenReturn(null);
        RagIndexService fallbackService = new RagIndexService(
                vectorStore, knowPostMapper, elasticsearchClient, new EsProperties(),
                org.mockito.Mockito.mock(com.tongji.storage.OssStorageService.class),
                emptyProvider);

        when(knowPostMapper.findDetailByIdWithoutCover(401L)).thenReturn(null);
        assertThatThrownBy(() -> fallbackService.reindexSinglePost(401L))
                .isInstanceOf(BusinessException.class)
                .hasMessage("未配置向量索引名称");
        verify(knowPostMapper).findDetailByIdWithoutCover(401L);
        verify(knowPostMapper, never()).findDetailById(401L);
    }
}
