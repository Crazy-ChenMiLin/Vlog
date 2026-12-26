package com.tongji.agentworkspace;

import com.tongji.agentworkspace.api.WorkspaceProjectController;
import com.tongji.agentworkspace.api.dto.AdminProjectPageResponse;
import com.tongji.agentworkspace.api.dto.ProjectDetailResponse;
import com.tongji.agentworkspace.api.dto.ProjectFileResponse;
import com.tongji.agentworkspace.api.dto.ProjectSummaryResponse;
import com.tongji.agentworkspace.enums.ProjectTaskStatusEnum;
import com.tongji.agentworkspace.service.WorkspaceProjectService;
import com.tongji.auth.config.SecurityConfig;
import com.tongji.auth.tokenservice.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.HttpRequestMethodNotSupportedException;

import java.time.Instant;
import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = WorkspaceProjectController.class)
@ActiveProfiles("test")
@Import(SecurityConfig.class)
class WorkspaceProjectControllerTest {
    private static final String ROOT = "/api/v1/agent-workspace";
    private static final String ID = "12873ce6-6e1d-4a01-90ff-a9e078a4363c";
    private static final Instant TIME = Instant.parse("2026-12-01T01:00:00Z");
    private static final ProjectSummaryResponse SUMMARY = new ProjectSummaryResponse(ID, "Research", TIME);
    private static final ProjectDetailResponse DETAIL = new ProjectDetailResponse(ID, "Research", TIME,
            List.of(new ProjectDetailResponse.FileSummaryResponse("31", "task-31.txt", TIME)), List.of(
            new ProjectDetailResponse.TaskResponse("31", "draft", ProjectTaskStatusEnum.SUCCEEDED, TIME, "31"),
            new ProjectDetailResponse.TaskResponse("32", "try", ProjectTaskStatusEnum.FAILED, TIME, null)));
    private static final ProjectFileResponse FILE = new ProjectFileResponse("31", "task-31.txt", "plain text", TIME);

    @Autowired private MockMvc mvc;
    @MockBean(name = "jwtDecoder") private JwtDecoder decoder;
    @MockBean private JwtService jwtService;
    @MockBean private WorkspaceProjectService projects;

    @Test
    void checksAccessTokenAndRejectsInvalidBodiesAndPaging() throws Exception {
        stubJwt("refresh", "refresh", 101);
        stubJwt("alice", "access", 101);
        mvc.perform(get(ROOT + "/projects")).andExpect(status().isUnauthorized());
        mvc.perform(get(ROOT + "/admin/projects/" + ID + "/files/31")).andExpect(status().isUnauthorized());
        mvc.perform(get(ROOT + "/projects/" + ID).header("Authorization", "Bearer refresh"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post(ROOT + "/projects").header("Authorization", "Bearer alice").contentType(APPLICATION_JSON)
                .content("{\"title\":\" \"}")).andExpect(status().isBadRequest());
        mvc.perform(post(ROOT + "/projects/" + ID + "/tasks").header("Authorization", "Bearer alice").contentType(APPLICATION_JSON)
                .content("{\"instruction\":\"" + "x".repeat(8_001) + "\"}")).andExpect(status().isBadRequest());
        mvc.perform(get(ROOT + "/admin/projects?size=101").header("Authorization", "Bearer alice"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        verifyNoInteractions(projects);
    }

    @Test
    void forwardsAuthenticatedOwnerAndReturnsExactProjectShapes() throws Exception {
        stubJwt("alice", "access", 101);
        when(projects.listOwned(101)).thenReturn(List.of(SUMMARY));
        when(projects.create(101, "Research")).thenReturn(SUMMARY);
        when(projects.getOwned(101, ID)).thenReturn(DETAIL);
        when(projects.createTask(101, ID, "try")).thenReturn(DETAIL);
        when(projects.getOwnedFile(101, ID, "31")).thenReturn(FILE);

        mvc.perform(get(ROOT + "/projects?ownerId=202").header("Authorization", "Bearer alice"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$[0].id").value(ID)).andExpect(jsonPath("$[0].ownerId").doesNotExist());
        mvc.perform(post(ROOT + "/projects").header("Authorization", "Bearer alice").contentType(APPLICATION_JSON)
                        .content("{\"title\":\"Research\",\"ownerId\":202,\"id\":\"not-client-owned\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.id").value(ID))
                .andExpect(jsonPath("$.updatedAt").value(TIME.toString()));
        mvc.perform(get(ROOT + "/projects/" + ID).header("Authorization", "Bearer alice"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.files[0].name").value("task-31.txt"))
                .andExpect(jsonPath("$.files[0].content").doesNotExist())
                .andExpect(jsonPath("$.tasks[0].status").value("succeeded"))
                .andExpect(jsonPath("$.tasks[0].fileId").value("31"));
        mvc.perform(post(ROOT + "/projects/" + ID + "/tasks").header("Authorization", "Bearer alice").contentType(APPLICATION_JSON)
                        .content("{\"instruction\":\"try\",\"projectId\":\"not-the-path\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.tasks[1].status").value("failed"))
                .andExpect(jsonPath("$.tasks[1].fileId").doesNotExist());
        mvc.perform(get(ROOT + "/projects/" + ID + "/files/31").header("Authorization", "Bearer alice"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.id").isString()).andExpect(jsonPath("$.id").value("31"))
                .andExpect(jsonPath("$.content").value("plain text"));
        verify(projects).listOwned(101);
        verify(projects).create(101, "Research");
        verify(projects).getOwned(101, ID);
        verify(projects).createTask(101, ID, "try");
        verify(projects).getOwnedFile(101, ID, "31");
    }

    @Test
    void routesAdminReadsSeparatelyAndDoesNotExposeAdminWrites() throws Exception {
        stubJwt("admin", "access", 303);
        var page = new AdminProjectPageResponse(List.of(new AdminProjectPageResponse.ItemResponse(ID, "Research", TIME,
                "101")), 1, 1, 20);
        when(projects.listForAdmin(303, 101L, 1, 20)).thenReturn(page);
        when(projects.getForAdmin(303, ID)).thenReturn(DETAIL);
        when(projects.getFileForAdmin(303, ID, "31")).thenReturn(FILE);
        mvc.perform(get(ROOT + "/admin/projects?ownerId=101").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].ownerId").value("101"));
        mvc.perform(get(ROOT + "/admin/projects/" + ID).header("Authorization", "Bearer admin"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(ID))
                .andExpect(jsonPath("$.ownerId").doesNotExist());
        mvc.perform(get(ROOT + "/admin/projects/" + ID + "/files/31").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.id").isString()).andExpect(jsonPath("$.id").value("31"))
                .andExpect(jsonPath("$.content").value("plain text"));
        mvc.perform(post(ROOT + "/admin/projects").header("Authorization", "Bearer admin").contentType(APPLICATION_JSON)
                        .content("{\"title\":\"Forbidden\"}"))
                .andExpect(result -> org.assertj.core.api.Assertions.assertThat(result.getResolvedException())
                        .isInstanceOf(HttpRequestMethodNotSupportedException.class));
        verify(projects).listForAdmin(303, 101L, 1, 20);
        verify(projects).getForAdmin(303, ID);
        verify(projects).getFileForAdmin(303, ID, "31");
        verifyNoMoreInteractions(projects);
    }

    private void stubJwt(String token, String type, long uid) {
        Jwt jwt = Jwt.withTokenValue(token).header("alg", "RS256").subject(Long.toString(uid))
                .claim("uid", uid).claim("token_type", type).build();
        when(decoder.decode(token)).thenReturn(jwt);
        when(jwtService.extractTokenType(jwt)).thenReturn(type);
        when(jwtService.extractUserId(jwt)).thenReturn(uid);
    }
}
