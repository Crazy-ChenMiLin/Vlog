package com.tongji.agentworkspace;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import com.tongji.agentworkspace.config.WorkspaceWorkerProperties;
import com.tongji.agentworkspace.external.WorkspaceHttpWorkerClient;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.ProjectTextRequest;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.RunMessage;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.RunRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WorkspaceHttpWorkerClientTest {
    private static final RunRequest REQUEST = new RunRequest("101", "conversation-1", List.of(new RunMessage("user", "hi")));
    private final ObjectMapper json = new ObjectMapper();
    private final WorkspaceWorkerProperties properties = new WorkspaceWorkerProperties();
    private final WorkspaceHttpWorkerClient client = new WorkspaceHttpWorkerClient(properties, json);
    private HttpServer server;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.start();
        properties.setEndpoint(URI.create("http://127.0.0.1:" + server.getAddress().getPort()));
        properties.setBearerToken("worker-secret");
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void disabledByDefault() {
        assertUnavailable();
    }

    @Test
    void sendsOnlyWorkerContractAndBearer() throws Exception {
        properties.setEnabled(true);
        AtomicReference<String> captured = new AtomicReference<>();
        server.createContext("/v1/run", exchange -> {
            captured.set(exchange.getRequestMethod() + " " + exchange.getRequestURI() + " "
                    + exchange.getRequestHeaders().getFirst("Authorization") + "\n"
                    + new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] reply = "{\"content\":\"done\"}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, reply.length);
            try (var out = exchange.getResponseBody()) {
                out.write(reply);
            }
        });

        assertThat(client.run(REQUEST).content()).isEqualTo("done");
        String[] received = captured.get().split("\n", 2);
        assertThat(received[0]).isEqualTo("POST /v1/run Bearer worker-secret");
        assertThat(json.readTree(received[1])).isEqualTo(json.readTree("""
                {"ownerId":"101","conversationId":"conversation-1","messages":[{"role":"user","content":"hi"}]}
                """));
    }

    @Test
    void sendsSingleTurnProjectTextWithoutConversationHistoryOrPaths() throws Exception {
        properties.setEnabled(true);
        AtomicReference<byte[]> wire = new AtomicReference<>();
        server.createContext("/v1/run", exchange -> {
            wire.set(exchange.getRequestBody().readAllBytes());
            byte[] reply = "{\"content\":\"plain text\",\"filename\":\"../../untrusted\"}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, reply.length);
            try (var out = exchange.getResponseBody()) {
                out.write(reply);
            }
        });
        assertThat(client.runProjectText(new ProjectTextRequest("101", "12873ce6-6e1d-4a01-90ff-a9e078a4363c", "draft"))
                .content()).isEqualTo("plain text");
        assertThat(json.readTree(wire.get())).isEqualTo(json.readTree("""
                {"mode":"project-text","ownerId":"101","projectId":"12873ce6-6e1d-4a01-90ff-a9e078a4363c","instruction":"draft"}
                """));
    }

    @Test
    void truncatesOnlyOldCompleteTurnsToFitWireBudget() throws Exception {
        properties.setEnabled(true);
        AtomicReference<byte[]> wire = new AtomicReference<>();
        server.createContext("/v1/run", exchange -> {
            wire.set(exchange.getRequestBody().readAllBytes());
            byte[] reply = "{\"content\":\"done\"}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, reply.length);
            try (var out = exchange.getResponseBody()) {
                out.write(reply);
            }
        });
        List<RunMessage> history = new ArrayList<>();
        for (int turn = 0; turn < 20; turn++) {
            history.add(new RunMessage("user", "问" + turn + "问".repeat(7_990)));
            history.add(new RunMessage("assistant", "答" + turn + "答".repeat(11_990)));
        }
        history.add(new RunMessage("user", "current question"));
        client.run(new RunRequest("101", "conversation-1", history));
        assertThat(wire.get().length).isLessThanOrEqualTo(262_144);
        var messages = json.readTree(wire.get()).path("messages");
        assertThat(messages.size()).isLessThan(history.size()).isGreaterThan(1);
        var expectedSuffix = json.valueToTree(history.subList(history.size() - messages.size(), history.size()));
        assertThat(messages).isEqualTo(expectedSuffix);
        assertThat(messages.get(0).path("role").asText()).isEqualTo("user");
        assertThat(messages.get(messages.size() - 1).path("content").asText()).isEqualTo("current question");
    }

    @Test
    void redactsUpstreamFailureAndRejectsMalformedOrOversizedReplies() {
        properties.setEnabled(true);
        var status = new java.util.concurrent.atomic.AtomicInteger(500);
        AtomicReference<String> payload = new AtomicReference<>("worker-private-data");
        server.createContext("/v1/run", exchange -> {
            byte[] bytes = payload.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status.get(), bytes.length);
            try (var out = exchange.getResponseBody()) {
                out.write(bytes);
            }
        });
        assertUnavailable();
        status.set(200);
        assertUnavailable();
        payload.set("{\"content\":\" \"}");
        assertUnavailable();
        payload.set("x".repeat(300_000));
        assertUnavailable();
    }

    private void assertUnavailable() {
        assertThatThrownBy(() -> client.run(REQUEST)).isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
            assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
            assertThat(ex.getMessage()).doesNotContain("worker-private-data", "worker-secret");
            assertThat(ex.getCause()).isNull();
        });
    }
}
