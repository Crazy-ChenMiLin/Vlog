package com.tongji.knowpost.pojo.dto;

import java.time.Instant;
import java.util.List;

public record KnowPostFeedCandidateDTO(Long id, Long creatorId, Instant publishTime, List<String> tags) {}
