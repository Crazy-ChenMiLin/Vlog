package com.tongji.agentworkspace.service.impl;

import com.tongji.admin.service.AdminAccessService;
import com.tongji.agentworkspace.api.dto.AdminProjectPageResponse;
import com.tongji.agentworkspace.api.dto.ProjectDetailResponse;
import com.tongji.agentworkspace.api.dto.ProjectFileResponse;
import com.tongji.agentworkspace.api.dto.ProjectSummaryResponse;
import com.tongji.agentworkspace.config.WorkspaceProjectProperties;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.ProjectTextRequest;
import com.tongji.agentworkspace.mapper.WorkspaceProjectMapper;
import com.tongji.agentworkspace.model.WorkspaceGeneratedKey;
import com.tongji.agentworkspace.model.WorkspaceProject;
import com.tongji.agentworkspace.service.WorkspaceProjectService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Semaphore;

import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_ANSWER_LENGTH;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_CONCURRENT_PROJECT_RUNS;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_PROJECTS_PER_OWNER;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_TASKS_PER_PROJECT;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.PROJECT_DB_TIMEOUT_SECONDS;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.RUN_LEASE;

@Slf4j
@Service
public class WorkspaceProjectServiceImpl implements WorkspaceProjectService {
    private final WorkspaceProjectMapper mapper;
    private final WorkspaceWorkerClient worker;
    private final AdminAccessService adminAccess;
    private final WorkspaceProjectProperties properties;
    private final TransactionTemplate write;
    private final TransactionTemplate read;
    private final Semaphore workerSlots = new Semaphore(MAX_CONCURRENT_PROJECT_RUNS);

    public WorkspaceProjectServiceImpl(WorkspaceProjectMapper mapper, WorkspaceWorkerClient worker,
                                       AdminAccessService adminAccess, WorkspaceProjectProperties properties,
                                       PlatformTransactionManager transactionManager) {
        this.mapper = mapper;
        this.worker = worker;
        this.adminAccess = adminAccess;
        this.properties = properties;
        write = new TransactionTemplate(transactionManager);
        write.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        write.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        write.setTimeout(PROJECT_DB_TIMEOUT_SECONDS);
        read = new TransactionTemplate(transactionManager);
        read.setReadOnly(true);
        read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        read.setTimeout(PROJECT_DB_TIMEOUT_SECONDS);
    }

    @Override
    public List<ProjectSummaryResponse> listOwned(long ownerId) {
        requireEnabled();
        return read.execute(status -> mapper.listOwned(ownerId).stream().map(WorkspaceProjectServiceImpl::toSummary).toList());
    }

    @Override
    public ProjectSummaryResponse create(long ownerId, String title) {
        requireEnabled();
        return write.execute(status -> {
            // Serialize per-owner creation so concurrent requests cannot exceed the project quota.
            if (mapper.lockOwner(ownerId) == null) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
            }
            if (mapper.countOwned(ownerId) >= MAX_PROJECTS_PER_OWNER) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "已达项目数量上限");
            }
            var key = new WorkspaceGeneratedKey();
            try {
                mapper.insertProject(ownerId, title.strip(), key);
            } catch (RuntimeException ex) {
                log.warn("agent_workspace_project_insert_failed owner_id={} error_type={}", ownerId,
                        ex.getClass().getSimpleName());
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "无法保存项目，请稍后重试");
            }
            return toSummary(mapper.getCreated(requireGenerated(key), ownerId));
        });
    }

    @Override
    public ProjectDetailResponse getOwned(long ownerId, String projectId) {
        requireEnabled();
        projectId = requireProjectId(projectId);
        return readDetail(ownerId, projectId);
    }

    @Override
    public ProjectFileResponse getOwnedFile(long ownerId, String projectId, String fileId) {
        requireEnabled();
        String canonicalId = requireProjectId(projectId);
        long fileKey = requireFileId(fileId);
        return read.execute(status -> requireFile(ownerId, canonicalId, fileKey));
    }

    @Override
    public ProjectDetailResponse createTask(long ownerId, String projectId, String instruction) {
        requireEnabled();
        String canonicalId = requireProjectId(projectId);
        var project = read.execute(status -> requireOwned(ownerId, canonicalId));
        // Do not record a task when availability is already known to be disabled or misconfigured.
        worker.requireAvailable();
        if (!workerSlots.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "工作台繁忙，请稍后重试");
        }
        try {
            long taskId = write.execute(status -> startTask(ownerId, project.id(), instruction));
            String content = runWorker(project, taskId, instruction);
            finishTask(project, taskId, content);
            return readDetail(ownerId, project.id());
        } finally {
            workerSlots.release();
        }
    }

    @Override
    public AdminProjectPageResponse listForAdmin(long actorId, Long ownerId, int page, int size) {
        adminAccess.requireAdmin(actorId);
        requireEnabled();
        var result = read.execute(status -> {
            long total = mapper.countForAdmin(ownerId);
            long lastPage = total == 0 ? 1 : (total - 1) / size + 1;
            int effectivePage = (int) Math.min(page, lastPage);
            var items = mapper.listForAdmin(ownerId, (long) (effectivePage - 1) * size, size).stream()
                    .map(row -> new AdminProjectPageResponse.ItemResponse(row.id(), row.title(),
                            Instant.ofEpochMilli(row.updatedAtMs()), Long.toString(row.ownerId())))
                    .toList();
            return new AdminProjectPageResponse(items, total, effectivePage, size);
        });
        log.info("agent_workspace_admin_project_list actor_id={} owner_filter_id={} project_ids={}", actorId, ownerId,
                result.items().stream().map(AdminProjectPageResponse.ItemResponse::id).toList());
        return result;
    }

    @Override
    public ProjectDetailResponse getForAdmin(long actorId, String projectId) {
        adminAccess.requireAdmin(actorId);
        requireEnabled();
        String canonicalId = requireProjectId(projectId);
        var access = read.execute(status -> {
            var project = requireProjectForAdmin(canonicalId);
            return new AuditedRead<>(project.ownerId(), toDetail(project));
        });
        log.info("agent_workspace_admin_project_detail actor_id={} owner_id={} project_id={}", actorId,
                access.ownerId(), canonicalId);
        return access.response();
    }

    @Override
    public ProjectFileResponse getFileForAdmin(long actorId, String projectId, String fileId) {
        adminAccess.requireAdmin(actorId);
        requireEnabled();
        String canonicalId = requireProjectId(projectId);
        long fileKey = requireFileId(fileId);
        var access = read.execute(status -> {
            var project = requireProjectForAdmin(canonicalId);
            return new AuditedRead<>(project.ownerId(), requireFile(project.ownerId(), project.id(), fileKey));
        });
        log.info("agent_workspace_admin_project_file actor_id={} owner_id={} project_id={} file_id={}", actorId,
                access.ownerId(), canonicalId, fileKey);
        return access.response();
    }

    private long startTask(long ownerId, String projectId, String instruction) {
        long rowId = requireOwnedLock(ownerId, projectId);
        mapper.failExpired(rowId);
        if (mapper.hasActiveTask(rowId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "该项目正在处理上一项任务");
        }
        if (mapper.countTasks(rowId) >= MAX_TASKS_PER_PROJECT) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "项目已达任务上限，请新建项目");
        }
        var key = new WorkspaceGeneratedKey();
        try {
            mapper.insertTask(rowId, instruction, RUN_LEASE.toMillis(), key);
        } catch (RuntimeException ex) {
            // A database error can contain echoed input; keep only metadata in operational logs.
            log.warn("agent_workspace_project_task_insert_failed project_id={} error_type={}", projectId,
                    ex.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "无法保存任务，请稍后重试");
        }
        mapper.touch(rowId);
        return requireGenerated(key);
    }

    private String runWorker(WorkspaceProject project, long taskId, String instruction) {
        try {
            var reply = worker.runProjectText(new ProjectTextRequest(Long.toString(project.ownerId()), project.id(), instruction));
            if (reply != null && reply.content() != null && !reply.content().isBlank()
                    && reply.content().length() <= MAX_ANSWER_LENGTH) {
                return reply.content();
            }
        } catch (RuntimeException ignored) {
            // Upstream failure details are not safe to persist or log.
        }
        log.warn("agent_workspace_project_worker_failed project_id={} task_id={}", project.id(), taskId);
        return null;
    }

    private void finishTask(WorkspaceProject project, long taskId, String content) {
        try {
            write.executeWithoutResult(status -> {
                long rowId = requireOwnedLock(project.ownerId(), project.id());
                if (content != null && mapper.succeedTask(rowId, taskId) == 1) {
                    // Best effort fallback below marks failure in a fresh transaction if this write rolls back.
                    if (mapper.insertFile(rowId, taskId, "task-" + taskId + ".txt", content) != 1) {
                        throw new IllegalStateException("Project artifact insert did not affect one row");
                    }
                    mapper.touch(rowId);
                } else {
                    failTask(rowId, taskId);
                }
            });
        } catch (RuntimeException ex) {
            log.warn("agent_workspace_project_finalize_failed project_id={} task_id={}", project.id(), taskId);
            try {
                write.executeWithoutResult(status -> failTask(requireOwnedLock(project.ownerId(), project.id()), taskId));
            } catch (RuntimeException failure) {
                // Do not leak a driver exception that may include prompt or artifact content. The lease fences it.
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "任务状态暂不可确认，请刷新项目后重试");
            }
        }
    }

    private void failTask(long rowId, long taskId) {
        if (mapper.failTask(rowId, taskId) == 1) {
            mapper.touch(rowId);
        }
    }

    private void requireEnabled() {
        if (!properties.isEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "项目工作台暂未启用");
        }
    }

    private WorkspaceProject requireOwned(long ownerId, String projectId) {
        var project = mapper.getOwned(projectId, ownerId);
        if (project == null) {
            throw notFound();
        }
        return project;
    }

    private WorkspaceProject requireProjectForAdmin(String projectId) {
        var project = mapper.getForAdmin(projectId);
        if (project == null) {
            throw notFound();
        }
        return project;
    }

    private long requireOwnedLock(long ownerId, String projectId) {
        Long rowId = mapper.lockOwned(projectId, ownerId);
        if (rowId == null) {
            throw notFound();
        }
        return rowId;
    }

    private ProjectFileResponse requireFile(long ownerId, String projectId, long fileId) {
        var file = mapper.getFile(projectId, ownerId, fileId);
        if (file == null) {
            throw notFound();
        }
        return new ProjectFileResponse(Long.toString(file.id()), file.name(), file.content(), Instant.ofEpochMilli(file.createdAtMs()));
    }

    private static String requireProjectId(String id) {
        if (id != null && id.length() == 36) {
            try {
                if (UUID.fromString(id).toString().equals(id)) {
                    return id;
                }
            } catch (IllegalArgumentException ignored) {
                // Treat malformed IDs the same as unavailable resources.
            }
        }
        throw notFound();
    }

    private static long requireFileId(String id) {
        try {
            long value = Long.parseLong(id);
            if (value > 0 && Long.toString(value).equals(id)) {
                return value;
            }
        } catch (NumberFormatException ignored) {
            // Treat malformed IDs the same as unavailable resources.
        }
        throw notFound();
    }

    private static long requireGenerated(WorkspaceGeneratedKey key) {
        if (key.getValue() <= 0) {
            throw new IllegalStateException("Database did not generate a valid workspace key");
        }
        return key.getValue();
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "项目或文件不存在");
    }

    private ProjectDetailResponse readDetail(long ownerId, String projectId) {
        return read.execute(status -> toDetail(requireOwned(ownerId, projectId)));
    }

    private static ProjectSummaryResponse toSummary(WorkspaceProject project) {
        return new ProjectSummaryResponse(project.id(), project.title(), Instant.ofEpochMilli(project.updatedAtMs()));
    }

    private ProjectDetailResponse toDetail(WorkspaceProject project) {
        var files = mapper.listFiles(project.id(), project.ownerId()).stream()
                .map(row -> new ProjectDetailResponse.FileSummaryResponse(Long.toString(row.id()), row.name(),
                        Instant.ofEpochMilli(row.createdAtMs())))
                .toList();
        var tasks = mapper.listTasks(project.id(), project.ownerId()).stream()
                .map(row -> new ProjectDetailResponse.TaskResponse(Long.toString(row.id()), row.instruction(), row.status(),
                        Instant.ofEpochMilli(row.createdAtMs()), row.fileId() == null ? null : Long.toString(row.fileId())))
                .toList();
        return new ProjectDetailResponse(project.id(), project.title(), Instant.ofEpochMilli(project.updatedAtMs()), files, tasks);
    }

    private record AuditedRead<T>(long ownerId, T response) {}
}
