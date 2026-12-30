package com.tongji.knowpost.config;

import org.junit.jupiter.api.AfterEach;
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

    @AfterEach
    void resetFlag() {
        KnowPostSchemaConfig.setCoverUrlAvailableForTest(false);
    }

    @Test
    void enablesCoverUrlWhenColumnExists() {
        when(provider.getIfAvailable()).thenReturn(jdbcTemplate);
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class))).thenReturn(1);

        new KnowPostSchemaConfig(provider).detectCoverUrlColumn();

        assertThat(KnowPostSchemaConfig.isCoverUrlAvailable()).isTrue();
        verify(jdbcTemplate, never()).execute(anyString());
        verify(jdbcTemplate, never()).update(anyString());
    }

    @Test
    void degradesToFallbackWhenColumnMissingWithoutRunningDdl() {
        KnowPostSchemaConfig.setCoverUrlAvailableForTest(true);
        when(provider.getIfAvailable()).thenReturn(jdbcTemplate);
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class))).thenReturn(0);

        new KnowPostSchemaConfig(provider).detectCoverUrlColumn();

        assertThat(KnowPostSchemaConfig.isCoverUrlAvailable()).isFalse();
        verify(jdbcTemplate, never()).execute(anyString());
        verify(jdbcTemplate, never()).update(anyString());
    }

    @Test
    void degradesWhenSchemaQueryThrows() {
        KnowPostSchemaConfig.setCoverUrlAvailableForTest(true);
        when(provider.getIfAvailable()).thenReturn(jdbcTemplate);
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class)))
                .thenThrow(new PermissionDeniedDataAccessException("denied", null));

        new KnowPostSchemaConfig(provider).detectCoverUrlColumn();

        assertThat(KnowPostSchemaConfig.isCoverUrlAvailable()).isFalse();
    }

    @Test
    void disablesCoverUrlWhenJdbcTemplateMissing() {
        KnowPostSchemaConfig.setCoverUrlAvailableForTest(true);
        when(provider.getIfAvailable()).thenReturn(null);

        new KnowPostSchemaConfig(provider).detectCoverUrlColumn();

        assertThat(KnowPostSchemaConfig.isCoverUrlAvailable()).isFalse();
    }
}
