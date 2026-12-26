package com.tongji.agentworkspace;

import com.tongji.admin.service.AdminAccessService;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient;
import com.tongji.agentworkspace.mapper.WorkspaceConversationMapper;
import com.tongji.agentworkspace.service.impl.WorkspaceConversationServiceImpl;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionFactoryBean;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Use a disposable local MySQL 8 schema initialized with schema.sql and add_agent_workspace.sql. */
@EnabledIfEnvironmentVariable(named = "AGENT_WORKSPACE_TEST_JDBC_URL", matches = ".+")
class WorkspaceMySqlTest {
    @Test
    void enforcesTwoOwnersAndSerializesAConcurrentTurnOnMysql() throws Exception {
        var dataSource = new DriverManagerDataSource(System.getenv("AGENT_WORKSPACE_TEST_JDBC_URL"),
                System.getenv("AGENT_WORKSPACE_TEST_DB_USER"), System.getenv("AGENT_WORKSPACE_TEST_DB_PASSWORD"));
        var sql = new JdbcTemplate(dataSource);
        var factory = new SqlSessionFactoryBean();
        factory.setDataSource(dataSource);
        var configuration = new org.apache.ibatis.session.Configuration();
        configuration.addMapper(WorkspaceConversationMapper.class);
        factory.setConfiguration(configuration);
        var mapper = new SqlSessionTemplate(factory.getObject()).getMapper(WorkspaceConversationMapper.class);
        var worker = mock(WorkspaceWorkerClient.class);
        var tx = new DataSourceTransactionManager(dataSource);
        var admin = mock(AdminAccessService.class);
        var backendA = new WorkspaceConversationServiceImpl(mapper, worker, admin, tx);
        var backendB = new WorkspaceConversationServiceImpl(mapper, worker, admin, tx);

        String firstEmail = UUID.randomUUID() + "@example.test";
        String secondEmail = UUID.randomUUID() + "@example.test";
        sql.update("INSERT INTO users (email, nickname) VALUES (?, 'Workspace owner'), (?, 'Other account')", firstEmail, secondEmail);
        try (var executor = Executors.newSingleThreadExecutor()) {
            long owner = sql.queryForObject("SELECT id FROM users WHERE email = ?", Long.class, firstEmail);
            long other = sql.queryForObject("SELECT id FROM users WHERE email = ?", Long.class, secondEmail);
            String id = backendA.create(owner, "First conversation").id();
            assertThat(backendA.listOwned(owner)).extracting(item -> item.id()).containsExactly(id);
            assertThat(backendB.listOwned(other)).isEmpty();
            assertThatThrownBy(() -> backendB.getOwned(other, id)).isInstanceOfSatisfying(ResponseStatusException.class,
                    ex -> assertThat(ex.getStatusCode().value()).isEqualTo(404));
            assertThatThrownBy(() -> backendB.addMessage(other, id, "not mine"))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            ex -> assertThat(ex.getStatusCode().value()).isEqualTo(404));

            var started = new CountDownLatch(1);
            var finish = new CountDownLatch(1);
            when(worker.run(any())).thenAnswer(invocation -> {
                started.countDown();
                if (!finish.await(5, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("test did not release worker");
                }
                return new WorkspaceWorkerClient.RunResponse("reply");
            });
            var first = executor.submit(() -> backendA.addMessage(owner, id, "message"));
            try {
                assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
                assertThat(backendB.getOwned(owner, id).running()).isTrue();
                assertThat(backendB.getOwned(owner, id).messages()).isEmpty();
                assertThatThrownBy(() -> backendB.addMessage(owner, id, "concurrent"))
                        .isInstanceOfSatisfying(ResponseStatusException.class,
                                ex -> assertThat(ex.getStatusCode().value()).isEqualTo(409));
            } finally {
                finish.countDown();
            }
            var result = first.get(5, TimeUnit.SECONDS);
            assertThat(result.running()).isFalse();
            assertThat(result.messages()).extracting(item -> item.role()).containsExactly("user", "assistant");
            assertThat(backendB.getOwned(owner, id).messages()).extracting(item -> item.content())
                    .containsExactly("message", "reply");
        } finally {
            sql.update("DELETE FROM users WHERE email IN (?, ?)", firstEmail, secondEmail);
        }
    }
}
