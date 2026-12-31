package com.tongji.storage.api;

import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.auth.tokenservice.JwtService;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.entity.KnowPost;
import com.tongji.market.MarketReadPolicy;
import com.tongji.market.MarketService;
import com.tongji.storage.OssStorageService;
import com.tongji.storage.api.dto.StoragePresignRequest;
import com.tongji.storage.api.dto.StoragePresignResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/storage")
@Validated
@RequiredArgsConstructor
@Tag(name = "存储 · 预签名直传", description = "为知文正文、图片、视频与附件生成对象存储直传预签名 URL")
public class StorageController {

    /** 视频直传允许的 Content-Type 白名单（对应独立视频桶）。 */
    private static final Set<String> VIDEO_CONTENT_TYPES = Set.of(
            "video/mp4", "video/webm", "video/quicktime", "video/x-matroska");

    /** 封面直传允许的图片 Content-Type 与扩展名映射白名单（禁止 SVG/HTML 等可执行类型）。 */
    private static final Map<String, Set<String>> IMAGE_TYPE_EXTENSIONS = Map.of(
            "image/jpeg", Set.of(".jpg", ".jpeg"),
            "image/png", Set.of(".png"),
            "image/webp", Set.of(".webp"),
            "image/gif", Set.of(".gif"),
            "image/bmp", Set.of(".bmp")
    );

    private final OssStorageService ossStorageService;
    private final JwtService jwtService;
    private final KnowPostMapper knowPostMapper;
    private final MarketReadPolicy marketReadPolicy;
    private final MarketService marketService;

    /**
     * 获取用于直传的 PUT 预签名 URL。
     */
    @Operation(summary = "生成直传预签名 URL", description = "需登录；postId 必须属于当前用户且未删除，scene 决定对象路径与 Content-Type，URL 有效期 10 分钟。")
    @PostMapping("/presign")
    public StoragePresignResponse presign(@Valid @RequestBody StoragePresignRequest request,
                                          @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);

        long postId;
        try {
            postId = Long.parseLong(request.postId());
        } catch (NumberFormatException e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "postId 非法");
        }

        // 权限校验：postId 必须属于当前用户
        KnowPost post = knowPostMapper.findById(postId);
        if (post == null || post.getCreatorId() == null || post.getCreatorId() != userId
                || "deleted".equals(post.getStatus())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "草稿不存在或无权限");
        }

        String scene = request.scene();
        String objectKey;
        String contentType = request.contentType().trim().toLowerCase(Locale.ROOT);
        String ext = normalizeExt(request.ext(), contentType, scene).trim().toLowerCase(Locale.ROOT);

        if ("knowpost_content".equals(scene)) {
            if (!ext.matches("\\.[A-Za-z0-9]{1,12}")) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "正文扩展名不合法");
            }
            if (OssStorageService.isHtmlUpload(ext, contentType)) {
                ext = ".html";
                contentType = OssStorageService.SAFE_HTML_CONTENT_TYPE;
            }
            boolean usePrivate = ossStorageService.privateContentEnabled()
                    || OssStorageService.isPrivateContent(post.getContentObjectKey()) || marketReadPolicy.isPaid(postId);
            objectKey = usePrivate ? OssStorageService.privatePostKey(postId, ext) : "posts/" + postId + "/content" + ext;
        } else if ("knowpost_image".equals(scene)) {
            String date = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneId.of("UTC")).format(Instant.now());
            String rand = UUID.randomUUID().toString().replaceAll("-", "").substring(0, 8);
            objectKey = "posts/" + postId + "/images/" + date + "/" + rand + ext;
        } else if ("knowpost_cover".equals(scene)) {
            Set<String> allowedExts = IMAGE_TYPE_EXTENSIONS.get(contentType);
            if (allowedExts == null || !allowedExts.contains(ext)) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "不支持的封面图片类型或扩展名不匹配");
            }
            String date = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneId.of("UTC")).format(Instant.now());
            String rand = UUID.randomUUID().toString().replaceAll("-", "").substring(0, 8);
            objectKey = "posts/" + postId + "/covers/" + date + "/" + rand + ext;
        } else if ("knowpost_video".equals(scene)) {
            if (!VIDEO_CONTENT_TYPES.contains(contentType)) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "不支持的视频类型");
            }
            String date = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneId.of("UTC")).format(Instant.now());
            String rand = UUID.randomUUID().toString().replaceAll("-", "").substring(0, 8);
            objectKey = "videos/" + postId + "/" + date + "/" + rand + ext;
        } else if ("knowpost_sale_attachment".equals(scene)) {
            marketService.requireApplicationAvailability();
            objectKey = OssStorageService.saleAttachmentKey(postId, ext.matches("\\.[A-Za-z0-9]{1,12}") ? ext : ".bin");
            contentType = "application/octet-stream";
        } else {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "不支持的上传场景");
        }

        int expiresIn = 600; // 10 分钟
        boolean isVideoScene = "knowpost_video".equals(scene);
        String putUrl = isVideoScene
                ? ossStorageService.generatePresignedPutUrl(ossStorageService.videoBucket(), objectKey, contentType, expiresIn)
                : ossStorageService.generatePresignedPutUrl(objectKey, contentType, expiresIn);
        String publicUrl;
        if (OssStorageService.isPrivateContent(objectKey)) {
            publicUrl = null;
        } else if (isVideoScene) {
            publicUrl = ossStorageService.publicUrl(ossStorageService.videoBucket(), objectKey);
        } else {
            publicUrl = ossStorageService.publicUrl(objectKey);
        }
        Map<String, String> headers = Map.of("Content-Type", contentType);
        return new StoragePresignResponse(objectKey, putUrl, publicUrl, headers, expiresIn);
    }

    private String normalizeExt(String ext, String contentType, String scene) {
        if (ext != null && !ext.isBlank()) {
            String trimmed = ext.trim();
            return trimmed.startsWith(".") ? trimmed : "." + trimmed;
        }
        if ("knowpost_content".equals(scene)) {
            return switch (contentType) {
                case "text/markdown" -> ".md";
                case "text/html" -> ".html";
                case "text/plain" -> ".txt";
                case "application/json" -> ".json";
                default -> ".bin";
            };
        }
        if ("knowpost_video".equals(scene)) {
            return switch (contentType) {
                case "video/mp4" -> ".mp4";
                case "video/webm" -> ".webm";
                case "video/quicktime" -> ".mov";
                case "video/x-matroska" -> ".mkv";
                default -> ".bin";
            };
        }
        return switch (contentType) {
            case "image/jpeg" -> ".jpg";
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            case "image/gif" -> ".gif";
            case "image/bmp" -> ".bmp";
            default -> ".img";
        };
    }
}
