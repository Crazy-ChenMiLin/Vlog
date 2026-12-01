package com.tongji.llm.searchService;

import com.tongji.market.MarketRepository;

import com.tongji.llm.enhanceService.HyDEService;
import com.tongji.llm.enhanceService.RrfFusionService;
import com.tongji.llm.DTO.RagRetrievalResultDTO;
import com.tongji.llm.config.RagConfig;
import com.tongji.llm.graphService.MainService;
import com.tongji.llm.graphService.model.GraphContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.ai.document.Document;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;

/**
 * RAG 检索总编排：原问题向量召回、HyDE 向量召回、可选 BM25 召回，再用 RRF 融合。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RagRetrievalService {
    private final RagIndexService indexService;
    private final RagVectorRetrievalService vectorRetrievalService;
    private final RagBm25RetrievalService bm25RetrievalService;
    private final MainService graphContextService;
    private final HyDEService hydeService;
    private final RrfFusionService rrfFusion;
    private final RagConfig ragConfig;
    private final MarketRepository marketRepository;

    public RagRetrievalResultDTO retrieveForPost(long postId, String question, int topK) {
        indexService.ensureIndexed(postId);
        return retrieveInternal(postId, question, topK, defaultOptions());
    }

    public RagRetrievalResultDTO retrieveGlobal(String question, int topK) {
        return retrieveInternal(null, question, topK, defaultOptions());
    }

    public RagRetrievalResultDTO retrieveForPost(long postId, String question, int topK, RagRetrievalOptions options) {
        indexService.ensureIndexed(postId);
        return retrieveInternal(postId, question, topK, options);
    }

    public RagRetrievalResultDTO retrieveGlobal(String question, int topK, RagRetrievalOptions options) {
        return retrieveInternal(null, question, topK, options);
    }

    public RagRetrievalResultDTO retrieveGlobal(String question, int topK, RagRetrievalOptions options, Long viewerId) {
        return retrieveInternal(null, question, topK, options, viewerId);
    }

    private RagRetrievalResultDTO retrieveInternal(Long postId, String question, int topK, RagRetrievalOptions options) {
        return retrieveInternal(postId, question, topK, options, null);
    }

    private RagRetrievalResultDTO retrieveInternal(Long postId, String question, int topK,
                                                  RagRetrievalOptions options, Long viewerId) {
        int candidateK = candidateK(topK);
        options = options == null ? defaultOptions() : options;
        GraphContext graphContext = resolveGraphContext(question, options);
        String bm25Query = options.useGraph() && !graphContext.isEmpty() ? graphContext.keywordQuery(question) : question;

        // HyDE 只生成向量召回用的辅助查询；GraphContext 打开时用关系摘要让假设答案更聚焦。
        String hydeQuestion = enrichHydeQuestion(question, graphContext);
        String hypotheticalAnswer = options.useHyde() ? safeHyde(question, hydeQuestion) : null;
        List<Document> originalDocs = options.useVector()
                ? safeVectorSearch(postId, question, candidateK, "original")
                : List.of();
        List<Document> hydeDocs = options.useVector() && options.useHyde() && StringUtils.hasText(hypotheticalAnswer)
                ? safeVectorSearch(postId, hypotheticalAnswer, candidateK, "hyde")
                : List.of();
        List<Document> keywordDocs = options.useBm25()
                ? safeBm25Search(postId, bm25Query, candidateK)
                : List.of();
        if (postId == null) {
            var candidateIds = java.util.stream.Stream.of(originalDocs, hydeDocs, keywordDocs)
                    .flatMap(List::stream).map(RagRetrievalService::documentPostId)
                    .filter(java.util.Objects::nonNull).distinct().toList();
            var hidden = viewerId == null ? marketRepository.protectedPosts(candidateIds)
                    : marketRepository.restrictedBodies(candidateIds, viewerId);
            originalDocs = withoutRestrictedContent(originalDocs, hidden);
            hydeDocs = withoutRestrictedContent(hydeDocs, hidden);
            keywordDocs = withoutRestrictedContent(keywordDocs, hidden);
        }

        // 只有一路召回有结果时不需要 RRF；多路召回时再按排名融合，避免空列表影响分数。
        List<List<Document>> rankedLists = nonEmptyLists(originalDocs, hydeDocs, keywordDocs);
        List<Document> fusedDocs = rankedLists.size() <= 1
                ? rankedLists.stream().findFirst().orElse(List.of()).stream().limit(candidateK).toList()
                : rrfFusion.fuse(rankedLists, candidateK);

        String scope = postId == null ? "global" : "post:" + postId;
        log.info("RAG retrieval scope={} graphEntities={} original={} hyde={} keyword={} fused={}",
                scope, graphContext.matchedEntities(), chunkIds(originalDocs), chunkIds(hydeDocs), chunkIds(keywordDocs), chunkIds(fusedDocs));
        return new RagRetrievalResultDTO(
                hypotheticalAnswer,
                RagVectorRetrievalService.MIN_SIMILARITY_SCORE,
                graphContext,
                originalDocs,
                hydeDocs,
                keywordDocs,
                fusedDocs
        );
    }

    private String safeHyde(String question, String hydeQuestion) {
        try {
            return hydeService.generateHypotheticalAnswer(hydeQuestion);
        } catch (Exception e) {
            log.warn("RAG hyde generation skipped question={} reason={}", question, e.getMessage());
            return null;
        }
    }

    private static List<Document> withoutRestrictedContent(List<Document> docs, java.util.Set<Long> hiddenPosts) {
        return docs.stream().filter(doc -> {
            Long postId = documentPostId(doc);
            return postId != null && !hiddenPosts.contains(postId);
        }).toList();
    }

    private static Long documentPostId(Document doc) {
        try {
            return Long.valueOf(String.valueOf(doc.getMetadata().get("postId")));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private List<Document> safeVectorSearch(Long postId, String query, int candidateK, String route) {
        try {
            return vectorRetrievalService.search(postId, query, candidateK);
        } catch (Exception e) {
            log.warn("RAG vector retrieval skipped route={} postId={} reason={}", route, postId, e.getMessage());
            return List.of();
        }
    }

    private List<Document> safeBm25Search(Long postId, String query, int candidateK) {
        try {
            return bm25RetrievalService.search(postId, query, candidateK);
        } catch (Exception e) {
            log.warn("RAG bm25 retrieval skipped postId={} reason={}", postId, e.getMessage());
            return List.of();
        }
    }

    private GraphContext resolveGraphContext(String question, RagRetrievalOptions options) {
        if (!options.useGraph()) {
            return GraphContext.empty();
        }
        if (options.graphContext() != null && !options.graphContext().isEmpty()) {
            return options.graphContext();
        }
        return graphContextService.build(question);
    }

    private int candidateK(int topK) {
        int safeTopK = Math.max(1, topK);
        int multiplier = Math.max(1, ragConfig.getRetrieval().getCandidateMultiplier());
        int cap = Math.max(safeTopK, ragConfig.getRetrieval().getMaxCandidates());
        return Math.min(cap, safeTopK * multiplier);
    }

    private RagRetrievalOptions defaultOptions() {
        RagConfig.Retrieval retrieval = ragConfig.getRetrieval();
        return RagRetrievalOptions.defaults(retrieval.isBm25Enabled(), retrieval.isGraphEnabled());
    }

    private String enrichHydeQuestion(String question, GraphContext graphContext) {
        if (graphContext.isEmpty() || !StringUtils.hasText(graphContext.relationSummary())) {
            return question;
        }
        return question.trim()
                + "\n\n已知知识图谱关系：\n"
                + graphContext.relationSummary();
    }

    @SafeVarargs
    private final List<List<Document>> nonEmptyLists(List<Document>... lists) {
        List<List<Document>> result = new ArrayList<>();
        for (List<Document> list : lists) {
            if (list != null && !list.isEmpty()) {
                result.add(list);
            }
        }
        return result;
    }

    private List<String> chunkIds(List<Document> docs) {
        return docs.stream()
                .map(document -> String.valueOf(document.getMetadata().get("chunkId")))
                .toList();
    }
}
