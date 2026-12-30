package com.tongji.knowpost.config;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.PermissionDeniedDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class KnowPostSchemaConfigTest {

    @Mock
    private ObjectProvider<JdbcTemplate> provider;

    @Mock
    private JdbcTemplate jdbcTemplate;

    @Test
    void enablesCoverUrlWhenColumnExists() {
        when(provider.getIfAvailable()).thenReturn(jdbcTemplate);
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class))).thenReturn(1);

        KnowPostSchemaConfig config = new KnowPostSchemaConfig(provider);
        config.detectCoverUrlColumn();

        assertThat(config.isCoverUrlAvailable()).isTrue();
        verify(jdbcTemplate, never()).execute(anyString());
        verify(jdbcTemplate, never()).update(anyString());
    }

    @Test
    void marksCoverUrlUnavailableWhenColumnMissingWithoutRunningDdl() {
        when(provider.getIfAvailable()).thenReturn(jdbcTemplate);
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class))).thenReturn(0);

        KnowPostSchemaConfig config = new KnowPostSchemaConfig(provider);
        config.detectCoverUrlColumn();

        assertThat(config.isCoverUrlAvailable()).isFalse();
        verify(jdbcTemplate, never()).execute(anyString());
        verify(jdbcTemplate, never()).update(anyString());
    }

    @Test
    void marksCoverUrlUnavailableWhenSchemaQueryThrows() {
        when(provider.getIfAvailable()).thenReturn(jdbcTemplate);
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class)))
                .thenThrow(new PermissionDeniedDataAccessException("denied", null));

        KnowPostSchemaConfig config = new KnowPostSchemaConfig(provider);
        config.detectCoverUrlColumn();

        assertThat(config.isCoverUrlAvailable()).isFalse();
    }

    @Test
    void disablesCoverUrlWhenJdbcTemplateMissingAndDefaultsFalseWhenConfigNull() {
        when(provider.getIfAvailable()).thenReturn(null);

        KnowPostSchemaConfig config = new KnowPostSchemaConfig(provider);
        config.detectCoverUrlColumn();

        assertThat(config.isCoverUrlAvailable()).isFalse();
        assertThat(KnowPostSchemaConfig.isCoverUrlAvailable(null)).isFalse();
    }
}
