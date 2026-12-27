package com.tongji.agentworkspace;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.admin.config.AdminProperties;
import com.tongji.admin.service.AdminAccessService;
import com.tongji.agentworkspace.api.WorkspaceProjectController;
import com.tongji.agentworkspace.api.WorkspaceValidationHandler;
import com.tongji.agentworkspace.config.WorkspaceProjectProperties;
import com.tongji.agentworkspace.config.WorkspaceWorkerProperties;
import com.tongji.agentworkspace.external.WorkspaceHttpWorkerClient;
import com.tongji.agentworkspace.mapper.WorkspaceProjectMapper;
import com.tongji.agentworkspace.service.impl.WorkspaceProjectServiceImpl;
import com.tongji.auth.config.AuthConfiguration;
import com.tongji.auth.config.AuthProperties;
import com.tongji.auth.config.SecurityConfig;
import com.tongji.auth.tokenservice.JwtService;
import com.tongji.common.web.GlobalExceptionHandler;
import com.tongji.user.domain.User;
import com.tongji.user.mapper.UserMapper;
import com.tongji.user.service.impl.UserServiceImpl;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.mybatis.spring.SqlSessionFactoryBean;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockServletContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.context.support.GenericWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.time.Duration;
import java.util.Base64;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.webAppContextSetup;

/**
 * From zhiguang_be: mvn -Dtest=WorkspaceProjectRuntimeTest test.
 * Set AGENT_WORKSPACE_TEST_JDBC_URL, AGENT_WORKSPACE_TEST_DB_USER, AGENT_WORKSPACE_TEST_DB_PASSWORD
 * for disposable local MySQL with schema.sql and add_agent_workspace_projects.sql, then set
 * AGENT_WORKSPACE_TEST_WORKER_DIR to the worker checkout with its pinned SDK installed (npm ci).
 * ZG_DSH_CLI optionally points to a separately installed copy of the same pinned SDK bin.js.
 * Node from PATH (or AGENT_WORKSPACE_TEST_NODE) launches only a loopback worker and synthetic provider.
 */
@EnabledIfEnvironmentVariable(named = "AGENT_WORKSPACE_TEST_JDBC_URL", matches = ".+")
@EnabledIfEnvironmentVariable(named = "AGENT_WORKSPACE_TEST_WORKER_DIR", matches = ".+")
class WorkspaceProjectRuntimeTest {
    private static final String ROOT = "/api/v1/agent-workspace";
    private static final String ALICE_PROMPT = "backend-chain-alice-private-instruction";
    private static final String BOB_PROMPT = "backend-chain-bob-private-instruction";
    private static final String ALICE_TEXT = "Alice result: 文本产物";
    private static final String BOB_TEXT = "Bob result: 第二个产物";
    private static final ObjectMapper JSON = new ObjectMapper();

    @TempDir Path scratch;

    @Test
    void authenticatesTwoOwnersAndAdminAndPersistsRealRuntimeText() throws Exception {
        String jdbcUrl = System.getenv("AGENT_WORKSPACE_TEST_JDBC_URL");
        assertThat(jdbcUrl).as("disposable loopback MySQL only")
                .matches("jdbc:mysql://(?:127\\.0\\.0\\.1|localhost|\\[::1\\])(?::[0-9]+)?/[A-Za-z0-9_]+(?:\\?.*)?");
        var dataSource = new DriverManagerDataSource(jdbcUrl, System.getenv("AGENT_WORKSPACE_TEST_DB_USER"),
                System.getenv("AGENT_WORKSPACE_TEST_DB_PASSWORD"));
        var sql = new JdbcTemplate(dataSource);
        String suffix = UUID.randomUUID() + "@example.test";
        String aliceEmail = "alice-" + suffix;
        String bobEmail = "bob-" + suffix;
        String adminEmail = "admin-" + suffix;
        try (var worker = WorkerFixture.start(scratch); var context = createContext(dataSource, worker)) {
            sql.update("INSERT INTO users (email, nickname, role) VALUES (?, 'Alice', 'USER'), (?, 'Bob', 'USER'), (?, 'Admin', 'ADMIN')",
                    aliceEmail, bobEmail, adminEmail);
            try {
                verifyChain(sql, context, aliceEmail, bobEmail, adminEmail);
            } finally {
                sql.update("DELETE FROM users WHERE email IN (?, ?, ?)", aliceEmail, bobEmail, adminEmail);
            }
            try (var paths = Files.list(worker.runDirectory())) {
                assertThat(paths.toList()).isEmpty();
            }
        }
    }

    private static void verifyChain(JdbcTemplate sql, GenericWebApplicationContext context,
                                    String aliceEmail, String bobEmail, String adminEmail) throws Exception {
        var mvc = webAppContextSetup(context).apply(springSecurity()).build();
        var jwt = context.getBean(JwtService.class);
        var alice = getUser(sql, aliceEmail);
        String aliceToken = bearer(jwt.issueTokenPair(alice).accessToken());
        String bobToken = bearer(jwt.issueTokenPair(getUser(sql, bobEmail)).accessToken());
        String adminToken = bearer(jwt.issueTokenPair(getUser(sql, adminEmail)).accessToken());
        mvc.perform(get(ROOT + "/projects")).andExpect(status().isUnauthorized());
        mvc.perform(get(ROOT + "/projects").header("Authorization", bearer(jwt.issueTokenPair(alice).refreshToken())))
                .andExpect(status().isUnauthorized());
        mvc.perform(get(ROOT + "/projects").header("Authorization", "Bearer invalid-signature"))
                .andExpect(status().isUnauthorized());

        String aliceProject = createProject(mvc, aliceToken, "Alice project");
        String aliceOtherProject = createProject(mvc, aliceToken, "Alternate Alice project");
        String bobProject = createProject(mvc, bobToken, "Bob project");
        mvc.perform(get(ROOT + "/projects").header("Authorization", bobToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(bobProject));
        mvc.perform(get(ROOT + "/projects/" + aliceProject).header("Authorization", bobToken)).andExpect(status().isNotFound());
        mvc.perform(post(ROOT + "/projects/" + aliceProject + "/tasks").header("Authorization", bobToken)
                .contentType(APPLICATION_JSON).content(instruction(BOB_PROMPT))).andExpect(status().isNotFound());
        String aliceFile = runTask(mvc, aliceToken, aliceProject, ALICE_PROMPT);
        String bobFile = runTask(mvc, bobToken, bobProject, BOB_PROMPT);
        verifyFile(mvc, "/projects/" + aliceProject, aliceFile, aliceToken, ALICE_TEXT);
        verifyFile(mvc, "/projects/" + bobProject, bobFile, bobToken, BOB_TEXT);
        for (var entry : new String[][] {{aliceProject, bobToken}, {aliceOtherProject, aliceToken}, {aliceProject, adminToken}}) {
            mvc.perform(get(ROOT + "/projects/" + entry[0] + "/files/" + aliceFile).header("Authorization", entry[1]))
                    .andExpect(status().isNotFound());
        }
        String adminProjectPath = "/admin/projects/" + aliceProject;
        mvc.perform(get(ROOT + "/admin/projects").header("Authorization", bobToken)).andExpect(status().isForbidden());
        mvc.perform(get(ROOT + adminProjectPath).header("Authorization", bobToken)).andExpect(status().isForbidden());
        mvc.perform(get(ROOT + adminProjectPath + "/files/" + aliceFile).header("Authorization", bobToken))
                .andExpect(status().isForbidden());
        mvc.perform(get(ROOT + "/admin/projects?ownerId=" + alice.getId()).header("Authorization", adminToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.items[0].ownerId").value(alice.getId().toString()));
        mvc.perform(get(ROOT + adminProjectPath).header("Authorization", adminToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.tasks[0].instruction").value(ALICE_PROMPT));
        verifyFile(mvc, adminProjectPath, aliceFile, adminToken, ALICE_TEXT);
        mvc.perform(get(ROOT + "/admin/projects/" + bobProject + "/files/" + aliceFile).header("Authorization", adminToken))
                .andExpect(status().isNotFound());

        assertThat(sql.queryForList("""
                SELECT f.content FROM agent_workspace_project_file f
                JOIN agent_workspace_project p ON p.row_id = f.project_row_id WHERE p.id IN (?, ?)
                """, String.class, aliceProject, bobProject)).containsExactlyInAnyOrder(ALICE_TEXT, BOB_TEXT);
    }

    private static User getUser(JdbcTemplate sql, String email) {
        return sql.queryForObject("SELECT id, nickname FROM users WHERE email = ?",
                (row, index) -> User.builder().id(row.getLong("id")).nickname(row.getString("nickname")).build(), email);
    }

    private static String createProject(MockMvc mvc, String token, String title) throws Exception {
        return read(mvc.perform(post(ROOT + "/projects").header("Authorization", token).contentType(APPLICATION_JSON)
                        .content(JSON.createObjectNode().put("title", title).toString()))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray()).path("id").asText();
    }

    private static String runTask(MockMvc mvc, String token, String project, String prompt) throws Exception {
        JsonNode result = read(mvc.perform(post(ROOT + "/projects/" + project + "/tasks").header("Authorization", token)
                        .contentType(APPLICATION_JSON).content(instruction(prompt)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.tasks.length()").value(1))
                .andExpect(jsonPath("$.tasks[0].status").value("succeeded"))
                .andExpect(jsonPath("$.files.length()").value(1)).andReturn().getResponse().getContentAsByteArray());
        String file = result.path("tasks").get(0).path("fileId").asText();
        assertThat(file).isNotBlank().isEqualTo(result.path("files").get(0).path("id").asText());
        return file;
    }

    private static void verifyFile(MockMvc mvc, String projectPath, String id, String token, String text) throws Exception {
        mvc.perform(get(ROOT + projectPath + "/files/" + id).header("Authorization", token))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("task-" + id + ".txt"))
                .andExpect(jsonPath("$.content").value(text));
    }

    private static String instruction(String prompt) {
        return JSON.createObjectNode().put("instruction", prompt).toString();
    }

    private static JsonNode read(byte[] json) throws Exception {
        return JSON.readTree(json);
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    private static GenericWebApplicationContext createContext(DriverManagerDataSource dataSource, WorkerFixture worker)
            throws Exception {
        var config = new org.apache.ibatis.session.Configuration();
        config.addMapper(WorkspaceProjectMapper.class);
        config.addMapper(UserMapper.class);
        var factory = new SqlSessionFactoryBean();
        factory.setDataSource(dataSource);
        factory.setMapperLocations(new ClassPathResource("mapper/UserMapper.xml"));
        factory.setConfiguration(config);
        var session = new SqlSessionTemplate(Objects.requireNonNull(factory.getObject()));
        var context = new GenericWebApplicationContext(new MockServletContext());
        var projectProps = new WorkspaceProjectProperties();
        projectProps.setEnabled(true);
        var workerProps = new WorkspaceWorkerProperties();
        workerProps.setEnabled(true);
        workerProps.setEndpoint(worker.uri());
        workerProps.setBearerToken(worker.token());
        var generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        var keys = generator.generateKeyPair();
        var auth = new AuthProperties();
        auth.getJwt().setPrivateKey(pem("PRIVATE KEY", keys.getPrivate().getEncoded()));
        auth.getJwt().setPublicKey(pem("PUBLIC KEY", keys.getPublic().getEncoded()));
        var authConfig = new AuthConfiguration(auth);

        new AnnotatedBeanDefinitionReader(context).register(WebConfig.class);
        context.registerBean("jwtDecoder", org.springframework.security.oauth2.jwt.JwtDecoder.class, authConfig::jwtDecoder);
        context.registerBean(JwtService.class, () -> new JwtService(authConfig.jwtEncoder(),
                context.getBean(org.springframework.security.oauth2.jwt.JwtDecoder.class), auth));
        context.registerBean(WorkspaceProjectServiceImpl.class, () -> new WorkspaceProjectServiceImpl(
                session.getMapper(WorkspaceProjectMapper.class), new WorkspaceHttpWorkerClient(workerProps, JSON),
                new AdminAccessService(new UserServiceImpl(session.getMapper(UserMapper.class)), new AdminProperties()),
                projectProps, new DataSourceTransactionManager(dataSource)));
        try {
            context.refresh();
            return context;
        } catch (RuntimeException failure) {
            context.close();
            throw failure;
        }
    }

    private static ByteArrayResource pem(String kind, byte[] der) {
        String value = "-----BEGIN " + kind + "-----\n" + Base64.getEncoder().encodeToString(der)
                + "\n-----END " + kind + "-----\n";
        return new ByteArrayResource(value.getBytes(StandardCharsets.US_ASCII));
    }

    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    @Import({SecurityConfig.class, WorkspaceProjectController.class, WorkspaceValidationHandler.class, GlobalExceptionHandler.class})
    static class WebConfig {
    }

    private record WorkerFixture(Process process, URI uri, String token, Path runDirectory) implements AutoCloseable {
        static WorkerFixture start(Path scratch) throws Exception {
            String token = "fixture-worker-" + UUID.randomUUID();
            var workerDir = Path.of(System.getenv("AGENT_WORKSPACE_TEST_WORKER_DIR")).toAbsolutePath();
            var runner = new ClassPathResource("agentworkspace/project-worker-fixture.mjs").getFile().toPath();
            var runs = Files.createDirectory(scratch.resolve("dsh-runs"));
            var stdout = scratch.resolve("worker.stdout.log");
            var stderr = scratch.resolve("worker.stderr.log");
            var builder = new ProcessBuilder(System.getenv().getOrDefault("AGENT_WORKSPACE_TEST_NODE", "node"), runner.toString(),
                    workerDir.toString(), runs.toString()).redirectOutput(stdout.toFile()).redirectError(stderr.toFile());
            builder.environment().put("ZG_BACKEND_FIXTURE_TOKEN", token);
            Process process = builder.start();
            try {
                long deadline = System.nanoTime() + Duration.ofSeconds(15).toNanos();
                while (process.isAlive() && System.nanoTime() < deadline) {
                    if (Files.exists(stdout)) {
                        for (String line : Files.readAllLines(stdout)) {
                            if (line.matches("READY http://127\\.0\\.0\\.1:[0-9]+")) {
                                URI uri = URI.create(line.substring("READY ".length()));
                                var request = HttpRequest.newBuilder(uri.resolve("/v1/run")).timeout(Duration.ofSeconds(5))
                                        .POST(HttpRequest.BodyPublishers.noBody()).build();
                                assertThat(HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.discarding()).statusCode())
                                        .isEqualTo(401);
                                return new WorkerFixture(process, uri, token, runs);
                            }
                        }
                    }
                    Thread.sleep(50);
                }
                throw new IllegalStateException("Loopback worker did not start: " + (Files.exists(stderr) ? Files.readString(stderr) : ""));
            } catch (Exception | AssertionError failure) {
                stop(process);
                throw failure;
            }
        }

        @Override public void close() throws Exception {
            stop(process);
        }

        private static void stop(Process process) throws Exception {
            process.getOutputStream().close();
            if (!process.waitFor(5, TimeUnit.SECONDS)) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly();
                assertThat(process.waitFor(5, TimeUnit.SECONDS)).isTrue();
            }
        }
    }
}
