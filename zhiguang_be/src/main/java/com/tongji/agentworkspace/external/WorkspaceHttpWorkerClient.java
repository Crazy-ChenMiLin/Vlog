package com.tongji.agentworkspace.external;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.agentworkspace.config.WorkspaceWorkerProperties;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_ANSWER_LENGTH;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_WORKER_REQUEST_BYTES;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_WORKER_RESPONSE_BYTES;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.WORKER_TIMEOUT;

@Component
public class WorkspaceHttpWorkerClient implements WorkspaceWorkerClient {
    private final WorkspaceWorkerProperties properties;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();

    public WorkspaceHttpWorkerClient(WorkspaceWorkerProperties properties, ObjectMapper json) {
        this.properties = properties;
        this.json = json;
    }

    @Override
    public void requireAvailable() {
        getWorkerEndpoint();
    }

    @Override
    public RunResponse run(RunRequest request) {
        return execute(() -> encodeBoundedRequest(request));
    }

    @Override
    public RunResponse runProjectText(ProjectTextRequest request) {
        return execute(() -> {
            byte[] body = json.writeValueAsBytes(new ProjectTextPayload("project-text", request.ownerId(),
                    request.projectId(), request.instruction()));
            if (body.length > MAX_WORKER_REQUEST_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "任务内容超过工作台处理上限");
            }
            return body;
        });
    }

    private record ProjectTextPayload(String mode, String ownerId, String projectId, String instruction) {}

    @FunctionalInterface
    private interface RequestEncoder {
        byte[] encode() throws IOException;
    }

    private RunResponse execute(RequestEncoder encoder) {
        URI uri = getWorkerEndpoint();
        CompletableFuture<HttpResponse<byte[]>> pending = null;
        try {
            byte[] body = encoder.encode();
            HttpRequest httpRequest = HttpRequest.newBuilder(uri)
                    .timeout(WORKER_TIMEOUT)
                    .header("Authorization", "Bearer " + properties.getBearerToken())
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            pending = http.sendAsync(httpRequest, ignored -> new BoundedBodySubscriber());
            // The outer deadline also covers a stalled or slowly streamed response body.
            HttpResponse<byte[]> response = pending.get(WORKER_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw unavailable();
            }
            var payload = json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(response.body());
            if (payload == null || !payload.isObject()) {
                throw unavailable();
            }
            var content = payload.path("content");
            if (!content.isTextual() || content.textValue().isBlank() || content.textValue().length() > MAX_ANSWER_LENGTH) {
                throw unavailable();
            }
            return new RunResponse(content.textValue());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | ExecutionException | TimeoutException | IllegalArgumentException ex) {
            throw unavailable();
        } finally {
            if (pending != null && !pending.isDone()) {
                pending.cancel(true);
            }
        }
    }

    private byte[] encodeBoundedRequest(RunRequest request) throws IOException {
        List<RunMessage> history = request.messages();
        for (int start = 0; start < history.size(); start += 2) {
            byte[] body = json.writeValueAsBytes(new RunRequest(request.ownerId(), request.conversationId(),
                    history.subList(start, history.size())));
            if (body.length <= MAX_WORKER_REQUEST_BYTES) {
                return body;
            }
        }
        throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "会话内容超过工作台处理上限，请新建会话");
    }

    private URI getWorkerEndpoint() {
        URI endpoint = properties.getEndpoint();
        String token = properties.getBearerToken();
        String path = endpoint == null ? null : endpoint.getRawPath();
        if (!properties.isEnabled() || endpoint == null || endpoint.getHost() == null
                || !("http".equalsIgnoreCase(endpoint.getScheme()) || "https".equalsIgnoreCase(endpoint.getScheme()))
                || endpoint.getRawUserInfo() != null || endpoint.getRawQuery() != null || endpoint.getRawFragment() != null
                || path == null || !(path.isEmpty() || "/".equals(path))
                || token == null || token.isEmpty() || !token.chars().allMatch(c -> c > 32 && c < 127)) {
            throw unavailable();
        }
        return endpoint.resolve("/v1/run");
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "工作台暂不可用，请稍后重试");
    }

    private static final class BoundedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {
        private final HttpResponse.BodySubscriber<byte[]> delegate = HttpResponse.BodySubscribers.ofByteArray();
        private Flow.Subscription subscription;
        private int bytes;

        @Override
        public CompletionStage<byte[]> getBody() {
            return delegate.getBody();
        }

        @Override
        public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            delegate.onSubscribe(subscription);
        }

        @Override
        public void onNext(List<ByteBuffer> chunk) {
            for (ByteBuffer part : chunk) {
                if (part.remaining() > MAX_WORKER_RESPONSE_BYTES - bytes) {
                    subscription.cancel();
                    delegate.onError(new IOException("Worker reply exceeded size limit"));
                    return;
                }
                bytes += part.remaining();
            }
            delegate.onNext(chunk);
        }

        @Override
        public void onError(Throwable error) {
            delegate.onError(error);
        }

        @Override
        public void onComplete() {
            delegate.onComplete();
        }
    }
}
