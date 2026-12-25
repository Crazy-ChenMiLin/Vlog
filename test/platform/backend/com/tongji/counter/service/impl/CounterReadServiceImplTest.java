package com.tongji.counter.service.impl;

import com.tongji.counter.schema.CounterSchema;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.redisson.api.RedissonClient;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.serializer.RedisSerializer;

import java.nio.ByteBuffer;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.same;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@Tag("unit")
class CounterReadServiceImplTest {
    @Test
    void readsBinaryCountersFromThePipeline() {
        var redis = mock(StringRedisTemplate.class);
        var service = new CounterReadServiceImpl(redis, mock(RedissonClient.class));
        byte[] sds = ByteBuffer.allocate(CounterSchema.SCHEMA_LEN * CounterSchema.FIELD_SIZE)
                .putInt(CounterSchema.IDX_LIKE * CounterSchema.FIELD_SIZE, 255)
                .putInt(CounterSchema.IDX_FAV * CounterSchema.FIELD_SIZE, 129)
                .array();
        when(redis.executePipelined(any(RedisCallback.class), same(RedisSerializer.byteArray())))
                .thenReturn(List.of(sds));

        assertThat(service.getCountsBatch("knowpost", List.of("10"), List.of("like", "fav")))
                .containsEntry("10", Map.of("like", 255L, "fav", 129L));
    }

    @Test
    void returnsOnlyIdsWithActiveFavoriteBitsInInputOrder() {
        var redis = mock(StringRedisTemplate.class);
        var service = new CounterReadServiceImpl(redis, mock(RedissonClient.class));
        when(redis.executePipelined(any(RedisCallback.class))).thenReturn(List.of(0L, true, 1L));

        assertThat(service.listFavedEntityIds("knowpost", List.of("10", "12", "11"), 88L))
                .containsExactly("12", "11");
    }
}
