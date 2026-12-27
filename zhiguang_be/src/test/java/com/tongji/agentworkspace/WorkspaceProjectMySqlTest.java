package com.tongji.agentworkspace;

import com.tongji.admin.service.AdminAccessService;
import com.tongji.agentworkspace.api.dto.ProjectDetailResponse.TaskResponse;
import com.tongji.agentworkspace.config.WorkspaceProjectProperties;
import com.tongji.agentworkspace.enums.ProjectTaskStatusEnum;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.ProjectTextRequest;
import com.tongji.agentworkspace.mapper.WorkspaceProjectMapper;
import com.tongji.agentworkspace.service.impl.WorkspaceProjectServiceImpl;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionFactoryBean;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.web.server.ResponseStatusException;

import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.AdditionalAnswers.delegatesTo;
import static org.mockito.Mockito.*;

/** Use a disposable local MySQL schema initialized with schema.sql and add_agent_workspace_projects.sql. */
@EnabledIfEnvironmentVariable(named = "AGENT_WORKSPACE_TEST_JDBC_URL", matches = ".+")
class WorkspaceProjectMySqlTest {
    @Test
    void enforcesProjectAndFileOwnershipCommitsAtomicallyAndFencesExpiredTasksAcrossInstances() throws Exception {
        var dataSource = new DriverManagerDataSource(System.getenv("AGENT_WORKSPACE_TEST_JDBC_URL"),
                System.getenv("AGENT_WORKSPACE_TEST_DB_USER"), System.getenv("AGENT_WORKSPACE_TEST_DB_PASSWORD"));
        var sql = new JdbcTemplate(dataSource);
        var config = new org.apache.ibatis.session.Configuration();
        config.addMapper(WorkspaceProjectMapper.class);
        var factory = new SqlSessionFactoryBean();
        factory.setDataSource(dataSource);
        factory.setConfiguration(config);
        var mapper = new SqlSessionTemplate(Objects.requireNonNull(factory.getObject())).getMapper(WorkspaceProjectMapper.class);
        var worker = mock(WorkspaceWorkerClient.class);
        var admin = mock(AdminAccessService.class);
        var properties = new WorkspaceProjectProperties();
        properties.setEnabled(true);
        var tx = new DataSourceTransactionManager(dataSource);
        var first = new WorkspaceProjectServiceImpl(mapper, worker, admin, properties, tx);
        var second = new WorkspaceProjectServiceImpl(mapper, worker, admin, properties, tx);

        String aliceEmail = UUID.randomUUID() + "@example.test";
        String bobEmail = UUID.randomUUID() + "@example.test";
        sql.update("INSERT INTO users (email, nickname) VALUES (?, 'Alice'), (?, 'Bob')", aliceEmail, bobEmail);
        try (var executor = Executors.newSingleThreadExecutor()) {
            long alice = sql.queryForObject("SELECT id FROM users WHERE email = ?", Long.class, aliceEmail);
            long bob = sql.queryForObject("SELECT id FROM users WHERE email = ?", Long.class, bobEmail);
            String project = first.create(alice, "  Alice project  ").id();
            String alternate = first.create(alice, "Another Alice project").id();
            assertThat(UUID.fromString(project).toString()).isEqualTo(project);
            assertThat(sql.queryForObject("SELECT id FROM agent_workspace_project WHERE owner_id = ? AND title = 'Alice project'",
                    String.class, alice)).isEqualTo(project);
            assertThat(second.listOwned(alice)).extracting(item -> item.id()).containsExactlyInAnyOrder(project, alternate);
            assertThat(second.listOwned(bob)).isEmpty();
            assertStatus(HttpStatus.NOT_FOUND, () -> second.getOwned(bob, project));
            assertStatus(HttpStatus.NOT_FOUND, () -> second.createTask(bob, project, "cross owner"));
            verifyNoInteractions(worker);

            var entered = new CountDownLatch(1);
            var release = new CountDownLatch(1);
            when(worker.runProjectText(new ProjectTextRequest(Long.toString(alice), project, "old"))).thenAnswer(call -> {
                entered.countDown();
                if (!release.await(10, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("test task did not release");
                }
                return new WorkspaceWorkerClient.RunResponse("stale");
            });
            when(worker.runProjectText(new ProjectTextRequest(Long.toString(alice), project, "new")))
                    .thenReturn(new WorkspaceWorkerClient.RunResponse("result\nverbatim"));
            var pending = executor.submit(() -> first.createTask(alice, project, "old"));
            String fileId;
            try {
                assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
                var running = second.getOwned(alice, project);
                assertThat(running.files()).isEmpty();
                assertThat(running.tasks()).extracting(TaskResponse::status).containsExactly(ProjectTaskStatusEnum.RUNNING);
                assertStatus(HttpStatus.CONFLICT, () -> second.createTask(alice, project, "overlap"));
                sql.update("UPDATE agent_workspace_project_task SET expires_at_ms = 0 WHERE id = ?",
                        Long.parseLong(running.tasks().getFirst().id()));
                assertThat(second.getOwned(alice, project).tasks()).extracting(TaskResponse::status)
                        .containsExactly(ProjectTaskStatusEnum.FAILED);
                var result = second.createTask(alice, project, "new");
                assertThat(result.tasks()).extracting(TaskResponse::status)
                        .containsExactly(ProjectTaskStatusEnum.FAILED, ProjectTaskStatusEnum.SUCCEEDED);
                var file = result.files().getFirst();
                fileId = file.id();
                assertThat(file.name()).isEqualTo("task-" + fileId + ".txt");
                assertThat(result.tasks().getLast().fileId()).isEqualTo(fileId);
            } finally {
                release.countDown();
            }
            assertThat(pending.get(5, TimeUnit.SECONDS).files()).hasSize(1);
            assertThat(first.getOwnedFile(alice, project, fileId).content()).isEqualTo("result\nverbatim");
            assertStatus(HttpStatus.NOT_FOUND, () -> first.getOwnedFile(bob, project, fileId));
            assertStatus(HttpStatus.NOT_FOUND, () -> first.getOwnedFile(alice, alternate, fileId));
            assertStatus(HttpStatus.NOT_FOUND, () -> first.getFileForAdmin(bob, alternate, fileId));
            assertThat(first.getFileForAdmin(bob, project, fileId).content()).isEqualTo("result\nverbatim");
            assertThat(first.listForAdmin(bob, alice, 1, 10).items()).allSatisfy(item ->
                    assertThat(item.ownerId()).isEqualTo(Long.toString(alice)));
            verify(admin, times(3)).requireAdmin(bob);

            when(worker.runProjectText(new ProjectTextRequest(Long.toString(alice), project, "worker failed")))
                    .thenThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "private upstream detail"));
            var failed = second.createTask(alice, project, "worker failed");
            assertThat(failed.files()).hasSize(1);
            assertThat(failed.tasks().getLast().status()).isEqualTo(ProjectTaskStatusEnum.FAILED);
            assertThat(failed.tasks().getLast().fileId()).isNull();

            // Use a mapper spy to throw after the real SQL insert: both successful writes must roll back.
            var failingMapper = mock(WorkspaceProjectMapper.class, delegatesTo(mapper));
            doAnswer(call -> {
                mapper.insertFile(call.getArgument(0), call.getArgument(1), call.getArgument(2), call.getArgument(3));
                throw new IllegalStateException("simulate failure after artifact insert");
            }).when(failingMapper).insertFile(anyLong(), anyLong(), anyString(), anyString());
            when(worker.runProjectText(new ProjectTextRequest(Long.toString(alice), project, "commit failed")))
                    .thenReturn(new WorkspaceWorkerClient.RunResponse("rolled back"));
            var faulting = new WorkspaceProjectServiceImpl(failingMapper, worker, admin, properties, tx);
            var rolledBack = faulting.createTask(alice, project, "commit failed");
            assertThat(rolledBack.files()).hasSize(1);
            assertThat(rolledBack.tasks().getLast().status()).isEqualTo(ProjectTaskStatusEnum.FAILED);
            assertThat(rolledBack.tasks().getLast().fileId()).isNull();
        } finally {
            sql.update("DELETE FROM users WHERE email IN (?, ?)", aliceEmail, bobEmail);
        }
    }

    private static void assertStatus(HttpStatus status, Runnable call) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(status));
    }
}
