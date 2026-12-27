package com.tongji.agentworkspace.api;

import com.tongji.agentworkspace.api.dto.AdminProjectPageResponse;
import com.tongji.agentworkspace.api.dto.ProjectCreateRequest;
import com.tongji.agentworkspace.api.dto.ProjectDetailResponse;
import com.tongji.agentworkspace.api.dto.ProjectFileResponse;
import com.tongji.agentworkspace.api.dto.ProjectSummaryResponse;
import com.tongji.agentworkspace.api.dto.ProjectTaskCreateRequest;
import com.tongji.agentworkspace.service.WorkspaceProjectService;
import com.tongji.auth.tokenservice.JwtService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Positive;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/agent-workspace")
@Tag(name = "智能工作台 · 项目", description = "管理个人工作台项目和文本产物，支持管理员只读审计查询")
@RequiredArgsConstructor
public class WorkspaceProjectController {
    private final WorkspaceProjectService projects;
    private final JwtService jwtService;

    @Operation(summary = "列出个人项目", description = "需访问令牌；仅返回当前用户的项目，按最近更新排序。")
    @GetMapping("/projects")
    public List<ProjectSummaryResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return projects.listOwned(WorkspaceActor.requireId(jwt, jwtService));
    }

    @Operation(summary = "创建个人项目", description = "需访问令牌；创建私有空项目，不调用工作进程。")
    @PostMapping("/projects")
    @ResponseStatus(HttpStatus.CREATED)
    public ProjectSummaryResponse create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ProjectCreateRequest request) {
        return projects.create(WorkspaceActor.requireId(jwt, jwtService), request.title());
    }

    @Operation(summary = "查询个人项目", description = "需访问令牌；他人的项目与不存在的项目均返回 404。")
    @GetMapping("/projects/{id}")
    public ProjectDetailResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id) {
        return projects.getOwned(WorkspaceActor.requireId(jwt, jwtService), id);
    }

    @Operation(summary = "运行项目任务", description = "需访问令牌及项目所有权；同项目一次只运行一项任务，已受理的失败写入任务状态。")
    @PostMapping("/projects/{id}/tasks")
    public ProjectDetailResponse createTask(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id,
                                            @Valid @RequestBody ProjectTaskCreateRequest request) {
        return projects.createTask(WorkspaceActor.requireId(jwt, jwtService), id, request.instruction());
    }

    @Operation(summary = "读取个人项目文件", description = "需访问令牌；仅可读取指定自有项目中的文本产物。")
    @GetMapping("/projects/{id}/files/{fileId}")
    public ProjectFileResponse getFile(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id,
                                       @PathVariable("fileId") String fileId) {
        return projects.getOwnedFile(WorkspaceActor.requireId(jwt, jwtService), id, fileId);
    }

    @Operation(summary = "分页查询工作台项目", description = "仅管理员可访问并记录审计；页码从 1 开始，可按所有者 ID 筛选。")
    @GetMapping("/admin/projects")
    public AdminProjectPageResponse listForAdmin(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(value = "ownerId", required = false) @Positive Long ownerId,
            @RequestParam(value = "page", defaultValue = "1") @Positive int page,
            @RequestParam(value = "size", defaultValue = "20") @Positive @Max(100) int size) {
        return projects.listForAdmin(WorkspaceActor.requireId(jwt, jwtService), ownerId, page, size);
    }

    @Operation(summary = "查询工作台项目详情", description = "仅管理员可跨用户只读访问并记录审计。")
    @GetMapping("/admin/projects/{id}")
    public ProjectDetailResponse getForAdmin(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id) {
        return projects.getForAdmin(WorkspaceActor.requireId(jwt, jwtService), id);
    }

    @Operation(summary = "读取工作台项目文件", description = "仅管理员可在指定项目中跨用户只读访问文本产物，并记录审计。")
    @GetMapping("/admin/projects/{id}/files/{fileId}")
    public ProjectFileResponse getFileForAdmin(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id,
                                                @PathVariable("fileId") String fileId) {
        return projects.getFileForAdmin(WorkspaceActor.requireId(jwt, jwtService), id, fileId);
    }
}
