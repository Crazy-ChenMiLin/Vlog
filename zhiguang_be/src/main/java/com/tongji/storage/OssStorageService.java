package com.tongji.storage;

import com.tongji.storage.config.OssProperties;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.GetPresignedObjectUrlArgs;
import io.minio.ListObjectsArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import io.minio.StatObjectArgs;
import io.minio.errors.ErrorResponseException;
import io.minio.http.Method;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class OssStorageService {

    private final OssProperties props;
    private static final String PRIVATE_PREFIX = "private/posts/";
    /** 交互网页在对象存储中统一以纯文本保存/返回，防止直接打开原始链接绕过前端 iframe 沙箱执行脚本。 */
    public static final String SAFE_HTML_CONTENT_TYPE = "text/plain; charset=utf-8";

    public boolean privateContentEnabled() {
        return StringUtils.hasText(props.getPrivateContentBucket())
                && !props.getPrivateContentBucket().equals(props.getBucket());
    }

    /**
     * 视频独立存储桶名；未配置 video-bucket 时回退主桶，保证向下兼容。
     */
    public String videoBucket() {
        return StringUtils.hasText(props.getVideoBucket()) ? props.getVideoBucket() : props.getBucket();
    }

    public boolean videoBucketEnabled() {
        return StringUtils.hasText(props.getVideoBucket())
                && !props.getVideoBucket().equals(props.getBucket());
    }

    public static boolean isPrivateContent(String key) {
        return key != null && key.startsWith(PRIVATE_PREFIX);
    }

    public static boolean isPrivatePostContent(long postId, String key) {
        String prefix = PRIVATE_PREFIX + postId + "/content/";
        return key != null && key.startsWith(prefix)
                && key.substring(prefix.length()).matches("[a-f0-9-]{36}\\.[A-Za-z0-9]{1,12}");
    }

    public static boolean isHtmlObjectKey(String objectKey) {
        if (objectKey == null) {
            return false;
        }
        String lower = objectKey.toLowerCase(java.util.Locale.ROOT);
        return lower.endsWith(".html") || lower.endsWith(".htm");
    }

    public static boolean isHtmlUpload(String ext, String contentType) {
        if (ext != null) {
            String lowerExt = ext.toLowerCase(java.util.Locale.ROOT);
            if (".html".equals(lowerExt) || ".htm".equals(lowerExt)) {
                return true;
            }
        }
        return contentType != null && contentType.toLowerCase(java.util.Locale.ROOT).startsWith("text/html");
    }

    public static String privatePostKey(long postId, String extension) {
        return PRIVATE_PREFIX + postId + "/content/" + java.util.UUID.randomUUID() + extension;
    }

    public static String saleAttachmentKey(long postId, String extension) {
        return saleAttachmentPrefix(postId) + java.util.UUID.randomUUID() + extension;
    }

    private static String saleAttachmentPrefix(long postId) {
        return "posts/" + postId + "/sale-attachments/";
    }

    public void verifySaleAttachment(long postId, String url) {
        String prefix = publicUrl(saleAttachmentPrefix(postId));
        URI origin = URI.create(prefix);
        if (url == null || origin.getHost() == null
                || !("https".equals(origin.getScheme()) || "http".equals(origin.getScheme()))
                || !url.startsWith(prefix)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请上传当前知文的审批附件");
        }
        String fileName = url.substring(prefix.length());
        if (!fileName.matches("[a-f0-9-]{36}\\.[A-Za-z0-9]{1,12}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "审批附件地址不合法");
        }
        try {
            if (buildClient().statObject(StatObjectArgs.builder().bucket(props.getBucket())
                    .object(saleAttachmentPrefix(postId) + fileName).build()).size() <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "审批附件不能为空");
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (ErrorResponseException e) {
            if ("NoSuchKey".equals(e.errorResponse().code()) || "NoSuchObject".equals(e.errorResponse().code())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "审批附件尚未上传");
            }
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "审批附件暂时无法核验", e);
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "审批附件暂时无法核验", e);
        }
    }

    public String signPrivateContent(String objectKey) {
        ensureConfigured();
        String bucket = contentBucket(objectKey);
        Map<String, String> queryParams = isHtmlObjectKey(objectKey)
                ? Map.of(
                        "response-cache-control", "private, no-store",
                        "response-content-type", SAFE_HTML_CONTENT_TYPE)
                : Map.of("response-cache-control", "private, no-store");
        try {
            return buildPresignClient().getPresignedObjectUrl(GetPresignedObjectUrlArgs.builder()
                    .method(Method.GET).bucket(bucket).object(objectKey).expiry(120)
                    .extraQueryParams(queryParams).build());
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "暂时无法生成正文读取地址", e);
        }
    }

    public void verifyPrivateContent(String objectKey) {
        try {
            buildClient().statObject(StatObjectArgs.builder().bucket(contentBucket(objectKey)).object(objectKey).build());
        } catch (ErrorResponseException e) {
            if ("NoSuchKey".equals(e.errorResponse().code()) || "NoSuchObject".equals(e.errorResponse().code())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "私有正文尚未上传");
            }
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "暂时无法核验私有正文", e);
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "暂时无法核验私有正文", e);
        }
    }

    /**
     * 删除公开桶中该知文残留的旧公开正文对象（免费转收费的审批前置条件）。
     * <p>正文迁移至私有桶后调用；失败只记录日志不抛出，由审批时的 readiness 核验兜底。</p>
     *
     * @return 实际删除的对象数
     */
    public int deletePublicContent(long postId) {
        String prefix = "posts/" + postId + "/content";
        List<String> removed = new ArrayList<>();
        try {
            for (var result : buildClient().listObjects(ListObjectsArgs.builder()
                    .bucket(props.getBucket()).prefix(prefix).recursive(true).build())) {
                String objectName = result.get().objectName();
                buildClient().removeObject(RemoveObjectArgs.builder()
                        .bucket(props.getBucket()).object(objectName).build());
                removed.add(objectName);
            }
            if (!removed.isEmpty()) {
                log.info("旧公开正文清理完成 postId={} objects={}", postId, removed);
            }
            return removed.size();
        } catch (Exception e) {
            log.warn("旧公开正文清理未完成 postId={} removed={} reason={}", postId, removed, e.getMessage());
            return removed.size();
        }
    }

    public String marketReadinessIssue(long postId, String objectKey) {        if (!isPrivatePostContent(postId, objectKey)) return "正文尚未迁移至私有存储";
        try {
            verifyPrivateContent(objectKey);
            MinioClient anonymousClient = MinioClient.builder().endpoint(trimTrailingSlash(props.getEndpoint()))
                    .region(props.getRegion()).build();
            try {
                anonymousClient.statObject(StatObjectArgs.builder().bucket(contentBucket(objectKey)).object(objectKey).build());
                return "正文存储桶允许匿名读取，请关闭公开访问后重新申请";
            } catch (ErrorResponseException e) {
                if (e.response().code() != 401 && e.response().code() != 403) throw e;
            }
            MinioClient client = buildClient();
            for (var result : client.listObjects(ListObjectsArgs.builder()
                    .bucket(props.getBucket()).prefix("posts/" + postId + "/content")
                    .recursive(true).maxKeys(1).build())) {
                result.get();
                return "旧公开正文仍存在，请完成旧对象和缓存清理后重新申请";
            }
            return null;
        } catch (ResponseStatusException e) {
            if (e.getStatusCode().value() == 409) return e.getReason();
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "暂时无法核验旧正文状态", e);
        }
    }

    private String contentBucket(String objectKey) {
        if (!isPrivateContent(objectKey)) return props.getBucket();
        if (!privateContentEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "私有正文存储未配置");
        }
        return props.getPrivateContentBucket();
    }

    public String uploadAvatar(long userId, MultipartFile file) {
        ensureConfigured();

        String original = file.getOriginalFilename();
        String ext = "";
        if (original != null && original.contains(".")) {
            ext = original.substring(original.lastIndexOf('.'));
        }
        String objectKey = props.getFolder() + "/" + userId + "-" + Instant.now().toEpochMilli() + ext;

        MinioClient client = buildClient();
        try {
            ensureBucketExists(client, props.getBucket());
            client.putObject(PutObjectArgs.builder()
                    .bucket(props.getBucket())
                    .object(objectKey)
                    .stream(file.getInputStream(), file.getSize(), -1)
                    .contentType(file.getContentType())
                    .build());
        } catch (Exception e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "头像文件读取失败");
        }

        return publicUrl(objectKey);
    }

    public String publicUrl(String objectKey) {
        return publicUrl(props.getBucket(), objectKey);
    }

    /**
     * 指定桶的公开访问地址：自定义域名（CDN）时可配置为不带桶路径的映射。
     */
    public String publicUrl(String bucket, String objectKey) {
        String base = StringUtils.hasText(props.getPublicDomain()) ? props.getPublicDomain() : props.getEndpoint();
        base = trimTrailingSlash(base);
        if (!StringUtils.hasText(base)) {
            return objectKey;
        }
        return base + publicObjectPath(base, bucket, objectKey);
    }

    private String publicObjectPath(String base, String bucket, String objectKey) {
        return hasPath(base)
                ? "/" + objectKey
                : "/" + bucket + "/" + objectKey;
    }

    private boolean hasPath(String base) {
        try {
            String path = URI.create(base).getPath();
            return path != null && !path.isBlank() && !"/".equals(path);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    /**
     * 生成用于直传的 PUT 预签名 URL。
     * 客户端必须在上传时设置与签名一致的 Content-Type。
     *
     * @param objectKey 目标对象键
     * @param contentType 上传内容类型（如 text/markdown, image/png）
     * @param expiresInSeconds 有效期秒数（建议 300-900）
     * @return 可直接用于 PUT 上传的预签名 URL
     */
    public String generatePresignedPutUrl(String objectKey, String contentType, int expiresInSeconds) {
        return generatePresignedPutUrl(contentBucket(objectKey), objectKey, contentType, expiresInSeconds);
    }

    /**
     * 指定桶的直传 PUT 预签名 URL（视频等独立桶场景使用）。
     * 客户端必须在上传时设置与签名一致的 Content-Type。
     */
    public String generatePresignedPutUrl(String bucket, String objectKey, String contentType, int expiresInSeconds) {
        ensureConfigured();
        // Bucket administration stays on the private endpoint. The URL returned
        // to a browser must instead use the HTTPS gateway it can actually reach.
        MinioClient internalClient = buildClient();
        MinioClient presignClient = buildPresignClient();
        try {
            if (!isPrivateContent(objectKey)) ensureBucketExists(internalClient, bucket);
            Map<String, String> extraHeaders = (contentType == null || contentType.isBlank())
                    ? Map.of()
                    : Map.of("Content-Type", contentType);
            return presignClient.getPresignedObjectUrl(
                    GetPresignedObjectUrlArgs.builder()
                            .method(Method.PUT)
                            .bucket(bucket)
                            .object(objectKey)
                            .expiry((int) Math.max(1, expiresInSeconds))
                            .extraHeaders(extraHeaders)
                            .build()
            );
        } catch (Exception e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "对象存储预签名失败");
        }
    }

    /**
     * 读取对象正文（UTF-8），用于 Agent 侧按需获取帖子正文。
     *
     * @param objectKey 对象键
     * @return 对象内容文本
     */
    public String readObject(String objectKey) {
        ensureConfigured();
        if (!StringUtils.hasText(objectKey)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "对象键为空");
        }
        MinioClient client = buildClient();
        try (InputStream in = client.getObject(GetObjectArgs.builder()
                .bucket(contentBucket(objectKey))
                .object(objectKey)
                .build())) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "对象存储读取失败");
        }
    }

    private void ensureConfigured() {
        if (!StringUtils.hasText(props.getEndpoint())
                || !StringUtils.hasText(props.getAccessKeyId())
                || !StringUtils.hasText(props.getAccessKeySecret())
                || !StringUtils.hasText(props.getBucket())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "对象存储未配置");
        }
    }

    private MinioClient buildClient() {
        return MinioClient.builder()
                .endpoint(trimTrailingSlash(props.getEndpoint()))
                .region(props.getRegion())
                .credentials(props.getAccessKeyId(), props.getAccessKeySecret())
                .build();
    }

    private MinioClient buildPresignClient() {
        String endpoint = resolvePresignEndpoint();
        return MinioClient.builder()
                .endpoint(endpoint)
                .region(props.getRegion())
                .credentials(props.getAccessKeyId(), props.getAccessKeySecret())
                .build();
    }

    String resolvePresignEndpoint() {
        String endpoint = StringUtils.hasText(props.getPresignEndpoint())
                ? props.getPresignEndpoint()
                : props.getEndpoint();
        return trimTrailingSlash(endpoint);
    }

    private void ensureBucketExists(MinioClient client, String bucket) {
        try {
            boolean exists = client.bucketExists(BucketExistsArgs.builder()
                    .bucket(bucket)
                    .build());
            if (!exists) {
                client.makeBucket(MakeBucketArgs.builder()
                        .bucket(bucket)
                        .build());
            }
        } catch (Exception e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "对象存储桶不可用");
        }
    }

    private String trimTrailingSlash(String endpoint) {
        return endpoint == null ? null : endpoint.replaceAll("/$", "");
    }
}
