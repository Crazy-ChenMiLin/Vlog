package com.tongji.agentworkspace;

import com.tongji.admin.service.AdminAccessService;
import com.tongji.agentworkspace.config.WorkspaceProjectProperties;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient;
import com.tongji.agentworkspace.mapper.WorkspaceProjectMapper;
import com.tongji.agentworkspace.model.WorkspaceProject;
import com.tongji.agentworkspace.model.WorkspaceProjectFile;
import com.tongji.agentworkspace.service.impl.WorkspaceProjectServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

class WorkspaceProjectServiceTest {
    private static final long OWNER = 101;
    private static final long OTHER = 202;
    private static final long ADMIN = 303;
    private static final String ID = "12873ce6-6e1d-4a01-90ff-a9e078a4363c";
    private final WorkspaceProjectMapper mapper = mock(WorkspaceProjectMapper.class);
    private final WorkspaceWorkerClient worker = mock(WorkspaceWorkerClient.class);
    private final AdminAccessService admin = mock(AdminAccessService.class);
    private final WorkspaceProjectProperties properties = new WorkspaceProjectProperties();
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private final WorkspaceProjectServiceImpl service = new WorkspaceProjectServiceImpl(mapper, worker, admin,
            properties, transactions);

    @BeforeEach
    void allowShortTransactions() {
        when(transactions.getTransaction(any())).thenAnswer(ignored -> new SimpleTransactionStatus());
    }

    @Test
    void disabledByDefaultWithoutAccessToUnmigratedTablesOrWorker() {
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.listOwned(OWNER));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.create(OWNER, "title"));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.getOwned(OWNER, ID));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.createTask(OWNER, ID, "prompt"));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.getOwnedFile(OWNER, ID, "31"));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.listForAdmin(ADMIN, null, 1, 20));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.getForAdmin(ADMIN, ID));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.getFileForAdmin(ADMIN, ID, "31"));
        verifyNoInteractions(mapper, worker, transactions);
    }

    @Test
    void ownerEndpointsNeverFallBackToAdminOrInvokeWorkerForAnotherOwner() {
        properties.setEnabled(true);
        assertThat(service.listOwned(OTHER)).isEmpty();
        assertStatus(HttpStatus.NOT_FOUND, () -> service.getOwned(OTHER, ID));
        assertStatus(HttpStatus.NOT_FOUND, () -> service.getOwnedFile(OTHER, ID, "31"));
        assertStatus(HttpStatus.NOT_FOUND, () -> service.createTask(OTHER, ID, "prompt"));
        assertStatus(HttpStatus.NOT_FOUND, () -> service.getOwnedFile(OWNER, ID, "../31"));
        verify(mapper).listOwned(OTHER);
        verify(mapper, times(2)).getOwned(ID, OTHER);
        verify(mapper).getFile(ID, OTHER, 31);
        verifyNoMoreInteractions(mapper);
        verifyNoInteractions(worker, admin);
    }

    @Test
    void checksAdminPermissionBeforeAnyProjectQuery() {
        properties.setEnabled(true);
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN)).when(admin).requireAdmin(OTHER);
        assertStatus(HttpStatus.FORBIDDEN, () -> service.listForAdmin(OTHER, OWNER, 1, 20));
        assertStatus(HttpStatus.FORBIDDEN, () -> service.getForAdmin(OTHER, ID));
        assertStatus(HttpStatus.FORBIDDEN, () -> service.getFileForAdmin(OTHER, ID, "31"));
        verifyNoInteractions(mapper, worker, transactions);
    }

    @Test
    void adminFileReadUsesRequestedProjectAndItsDatabaseOwner() {
        properties.setEnabled(true);
        when(mapper.getForAdmin(ID)).thenReturn(new WorkspaceProject(1, ID, OWNER, "Title", 0));
        when(mapper.getFile(ID, OWNER, 31)).thenReturn(new WorkspaceProjectFile(31, "task-31.txt", "plain", 0));
        assertThat(service.getFileForAdmin(ADMIN, ID, "31").content()).isEqualTo("plain");
        var order = inOrder(admin, mapper);
        order.verify(admin).requireAdmin(ADMIN);
        order.verify(mapper).getForAdmin(ID);
        order.verify(mapper).getFile(ID, OWNER, 31);
        order.verifyNoMoreInteractions();
        verifyNoInteractions(worker);
    }

    private static void assertStatus(HttpStatus status, Runnable call) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(status));
    }
}
