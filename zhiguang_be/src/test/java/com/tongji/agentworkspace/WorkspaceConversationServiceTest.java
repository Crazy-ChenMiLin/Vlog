package com.tongji.agentworkspace;

import com.tongji.admin.service.AdminAccessService;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.RunMessage;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.RunRequest;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.RunResponse;
import com.tongji.agentworkspace.mapper.WorkspaceConversationMapper;
import com.tongji.agentworkspace.model.WorkspaceConversation;
import com.tongji.agentworkspace.model.WorkspaceMessage;
import com.tongji.agentworkspace.service.impl.WorkspaceConversationServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class WorkspaceConversationServiceTest {
    private static final long OWNER = 101;
    private static final long OTHER = 202;
    private static final String ID = "1e930d8f-06f7-4d00-9d2e-9f0fa8271730";
    private static final WorkspaceConversation OWNED = new WorkspaceConversation(ID, OWNER, "Title", 123, false);
    private final WorkspaceConversationMapper mapper = mock(WorkspaceConversationMapper.class);
    private final WorkspaceWorkerClient worker = mock(WorkspaceWorkerClient.class);
    private final AdminAccessService admin = mock(AdminAccessService.class);
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private final WorkspaceConversationServiceImpl service = new WorkspaceConversationServiceImpl(mapper, worker, admin, transactions);

    @BeforeEach
    void setUp() {
        when(transactions.getTransaction(any())).thenAnswer(invocation -> new SimpleTransactionStatus());
        when(mapper.getOwned(ID, OWNER)).thenReturn(OWNED);
    }

    @Test
    void onlyOwnerCanListReadOrSendEvenWhenWorkerDisabled() {
        when(mapper.listOwned(OWNER)).thenReturn(List.of(OWNED));
        assertThat(service.listOwned(OWNER)).extracting(item -> item.id()).containsExactly(ID);
        assertThat(service.listOwned(OTHER)).isEmpty();
        assertThat(service.getOwned(OWNER, ID).messages()).isEmpty();
        assertStatus(HttpStatus.NOT_FOUND, () -> service.getOwned(OTHER, ID));
        assertStatus(HttpStatus.NOT_FOUND, () -> service.addMessage(OTHER, ID, "hidden"));
        verify(mapper, never()).listMessages(ID, OTHER);
        verifyNoInteractions(worker);
    }

    @Test
    void sendsVerifiedIdsAndPersistsPairAfterFencingWithSameToken() {
        when(mapper.claimRun(eq(ID), eq(OWNER), anyString(), anyLong())).thenReturn(1);
        when(mapper.finishRun(eq(ID), eq(OWNER), anyString())).thenReturn(1);
        var prior = new WorkspaceMessage(1L, "user", "prior", 100);
        var priorReply = new WorkspaceMessage(2L, "assistant", "earlier answer", 100);
        when(mapper.listRecentMessages(ID, OWNER, 40)).thenReturn(List.of(priorReply, prior));
        when(mapper.listMessages(ID, OWNER)).thenReturn(List.of(prior, priorReply,
                new WorkspaceMessage(3L, "user", "question", 123), new WorkspaceMessage(4L, "assistant", "answer", 123)));
        when(worker.run(any())).thenAnswer(invocation -> {
            verify(transactions).commit(any());
            return new RunResponse("answer");
        });

        var result = service.addMessage(OWNER, ID, "question");
        assertThat(result.running()).isFalse();
        assertThat(result.messages()).extracting(item -> item.content()).containsExactly("prior", "earlier answer", "question", "answer");
        var token = ArgumentCaptor.forClass(String.class);
        var order = inOrder(mapper, worker);
        order.verify(mapper).claimRun(eq(ID), eq(OWNER), token.capture(), anyLong());
        order.verify(worker).run(new RunRequest("101", ID,
                List.of(new RunMessage("user", "prior"), new RunMessage("assistant", "earlier answer"),
                         new RunMessage("user", "question"))));
        order.verify(mapper).finishRun(ID, OWNER, token.getValue());
        order.verify(mapper).insertTurn(ID, "question", "answer", 123);
        verify(mapper, never()).releaseRun(anyString(), anyLong(), anyString());
    }

    @Test
    void disabledWorkerDoesNotClaimOrPersist() {
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE)).when(worker).requireAvailable();
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.addMessage(OWNER, ID, "question"));
        verify(mapper, never()).claimRun(anyString(), anyLong(), anyString(), anyLong());
        verify(mapper, never()).insertTurn(anyString(), anyString(), anyString(), anyLong());
    }

    @Test
    void failingWorkerReleasesOnlyItsOwnLeaseWithoutPersisting() {
        when(mapper.claimRun(eq(ID), eq(OWNER), anyString(), anyLong())).thenReturn(1);
        when(worker.run(any())).thenThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE));
        assertStatus(HttpStatus.SERVICE_UNAVAILABLE, () -> service.addMessage(OWNER, ID, "question"));
        var token = ArgumentCaptor.forClass(String.class);
        verify(mapper).claimRun(eq(ID), eq(OWNER), token.capture(), anyLong());
        verify(mapper).releaseRun(ID, OWNER, token.getValue());
        verify(mapper, never()).insertTurn(anyString(), anyString(), anyString(), anyLong());
    }

    @Test
    void rejectsSimultaneousAndStaleCallsWithoutPersisting() {
        when(mapper.claimRun(eq(ID), eq(OWNER), anyString(), anyLong())).thenReturn(0, 1);
        assertStatus(HttpStatus.CONFLICT, () -> service.addMessage(OWNER, ID, "contender"));
        verify(worker, never()).run(any());
        when(worker.run(any())).thenReturn(new RunResponse("stale reply"));
        assertStatus(HttpStatus.CONFLICT, () -> service.addMessage(OWNER, ID, "expired"));
        verify(mapper, never()).insertTurn(anyString(), anyString(), anyString(), anyLong());
    }

    @Test
    void databaseFailureRollsBackBeforeReleasingLease() {
        when(mapper.claimRun(eq(ID), eq(OWNER), anyString(), anyLong())).thenReturn(1);
        when(mapper.finishRun(eq(ID), eq(OWNER), anyString())).thenReturn(1);
        when(worker.run(any())).thenReturn(new RunResponse("answer"));
        doThrow(new IllegalStateException("insert failure")).when(mapper).insertTurn(ID, "question", "answer", 123);
        assertThatThrownBy(() -> service.addMessage(OWNER, ID, "question")).isInstanceOf(IllegalStateException.class);
        var order = inOrder(mapper, transactions);
        order.verify(mapper).insertTurn(ID, "question", "answer", 123);
        order.verify(transactions).rollback(any());
        order.verify(mapper).releaseRun(eq(ID), eq(OWNER), anyString());
    }

    @Test
    void onlyAdminMayReadAcrossUsersAndFilterResults() {
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN)).when(admin).requireAdmin(OTHER);
        assertStatus(HttpStatus.FORBIDDEN, () -> service.getForAdmin(OTHER, ID));
        assertStatus(HttpStatus.FORBIDDEN, () -> service.listForAdmin(OTHER, OWNER, 1, 20));
        verify(mapper, never()).getByIdForAdmin(anyString());
        verify(mapper, never()).listForAdmin(any(), anyLong(), anyInt());

        when(mapper.getByIdForAdmin(ID)).thenReturn(OWNED);
        when(mapper.listForAdmin(OWNER, 20, 20)).thenReturn(List.of(OWNED));
        when(mapper.countForAdmin(OWNER)).thenReturn(24L);
        assertThat(service.getForAdmin(303L, ID).id()).isEqualTo(ID);
        var page = service.listForAdmin(303L, OWNER, 2, 20);
        assertThat(page.total()).isEqualTo(24L);
        assertThat(page.items()).extracting(item -> item.ownerId()).containsExactly("101");
        var stalePage = service.listForAdmin(303L, OWNER, 999, 20);
        assertThat(stalePage.page()).isEqualTo(2);
        assertThat(stalePage.items()).extracting(item -> item.ownerId()).containsExactly("101");
        verify(admin, times(3)).requireAdmin(303L);
    }

    @Test
    void rejectsInvalidAdminPagingBeforeQuerying() {
        assertStatus(HttpStatus.BAD_REQUEST, () -> service.listForAdmin(303L, null, 1, 0));
        assertStatus(HttpStatus.BAD_REQUEST, () -> service.listForAdmin(303L, null, 0, 20));
        assertStatus(HttpStatus.BAD_REQUEST, () -> service.listForAdmin(303L, null, 1, 101));
        verify(mapper, never()).countForAdmin(any());
    }

    private static void assertStatus(HttpStatus status, Runnable call) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode()).isEqualTo(status));
    }
}
