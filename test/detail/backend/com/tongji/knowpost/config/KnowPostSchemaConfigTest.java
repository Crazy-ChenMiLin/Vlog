package com.tongji.knowpost.config;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class KnowPostSchemaConfigTest {

    @Mock
    private JdbcTemplate jdbcTemplate;

    @Test
    void addsCoverUrlColumnAndBackfillsValidJsonOnceWhenMissing() {
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class))).thenReturn(0);

        new KnowPostSchemaConfig(jdbcTemplate).ensureCoverUrlColumn();

        verify(jdbcTemplate).execute(contains("ADD COLUMN cover_url TEXT NULL"));
        verify(jdbcTemplate).update(contains("JSON_VALID(img_urls) = 1"));
    }

    @Test
    void skipsMigrationWhenColumnAlreadyExists() {
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class))).thenReturn(1);

        new KnowPostSchemaConfig(jdbcTemplate).ensureCoverUrlColumn();

        verify(jdbcTemplate, never()).execute(anyString());
        verify(jdbcTemplate, never()).update(anyString());
    }

    @Test
    void toleratesConcurrentColumnCreationAndFailsFastOnUnexpectedErrors() {
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class)))
                .thenReturn(0, 1);
        doThrow(new DataAccessResourceFailureException("Duplicate column name 'cover_url'"))
                .when(jdbcTemplate).execute(anyString());

        new KnowPostSchemaConfig(jdbcTemplate).ensureCoverUrlColumn();
        verify(jdbcTemplate, never()).update(anyString());

        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class)))
                .thenReturn(0, 0);
        assertThatThrownBy(() -> new KnowPostSchemaConfig(jdbcTemplate).ensureCoverUrlColumn())
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void failsFastWhenBackfillUpdateFails() {
        when(jdbcTemplate.queryForObject(contains("information_schema.TABLES"), eq(Integer.class))).thenReturn(1);
        when(jdbcTemplate.queryForObject(contains("information_schema.COLUMNS"), eq(Integer.class))).thenReturn(0);
        when(jdbcTemplate.update(anyString())).thenThrow(new DataAccessResourceFailureException("update failed"));

        assertThatThrownBy(() -> new KnowPostSchemaConfig(jdbcTemplate).ensureCoverUrlColumn())
                .isInstanceOf(IllegalStateException.class);
    }
}
