package com.tongji.profile.service.impl;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.profile.api.dto.ProfilePatchRequest;
import com.tongji.user.domain.User;
import com.tongji.user.mapper.UserMapper;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 个人资料 PATCH 的服务层用例。
 *
 * <p>重点锁住 2026-12 修复的线上问题：编辑资料页曾经把「手机号」一起提交，而后端
 * {@link ProfilePatchRequest} 没有 {@code phone} 字段——Jackson 会把它当未知属性忽略，
 * 于是「只改手机号」会变成一个空请求，返回 400「未提交任何更新字段」，用户侧表现为
 * 「编辑资料保存失败」。这个用例用真实反序列化路径复现，防止字段再次悄悄漂移。</p>
 */
@Tag("unit")
class ProfileServiceImplTest {

    private final UserMapper userMapper = mock(UserMapper.class);
    private final ProfileServiceImpl service = new ProfileServiceImpl(userMapper);

    /** 与 Spring Boot 默认一致：忽略未知属性，这样前端多传字段不会报错，只会被丢掉。 */
    private final ObjectMapper objectMapper = new ObjectMapper()
            .findAndRegisterModules()
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    private static User user(long id, String nickname) {
        User user = new User();
        user.setId(id);
        user.setNickname(nickname);
        user.setTagsJson("[]");
        return user;
    }

    @Test
    void emptyPatchIsRejected() {
        when(userMapper.findById(1L)).thenReturn(user(1L, "旧昵称"));

        ProfilePatchRequest empty = new ProfilePatchRequest(null, null, null, null, null, null, null);

        assertThatThrownBy(() -> service.updateProfile(1L, empty))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("未提交任何更新字段");
        verify(userMapper, never()).updateProfile(any());
    }

    @Test
    void phoneOnlyPayloadDegradesToEmptyRequest() throws Exception {
        when(userMapper.findById(1L)).thenReturn(user(1L, "旧昵称"));

        // 这就是「编辑资料页只改了手机号」时真正发到后端的东西
        String json = "{\"phone\":\"13800000000\"}";
        ProfilePatchRequest request = objectMapper.readValue(json, ProfilePatchRequest.class);

        assertThat(request.nickname()).isNull();
        assertThat(request.bio()).isNull();
        assertThat(request.tagJson()).isNull();
        assertThatThrownBy(() -> service.updateProfile(1L, request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("未提交任何更新字段");
    }

    @Test
    void nicknameWithPhoneStillUpdatesNicknameAndIgnoresPhone() throws Exception {
        when(userMapper.findById(1L)).thenReturn(user(1L, "旧昵称"), user(1L, "新昵称"));
        ProfilePatchRequest request = objectMapper.readValue(
                "{\"nickname\":\" 新昵称 \",\"phone\":\"13800000000\"}", ProfilePatchRequest.class);

        var response = service.updateProfile(1L, request);

        verify(userMapper).updateProfile(argThat(patch -> "新昵称".equals(patch.getNickname())
                && patch.getId() != null && patch.getId() == 1L));
        assertThat(response.nickname()).isEqualTo("新昵称");
    }

    @Test
    void takenZgIdIsRejected() {
        when(userMapper.findById(1L)).thenReturn(user(1L, "旧昵称"));
        when(userMapper.existsByZgIdExceptId(eq("taken_id"), anyLong())).thenReturn(true);

        ProfilePatchRequest request = new ProfilePatchRequest(
                null, null, null, null, "taken_id", null, null);

        assertThatThrownBy(() -> service.updateProfile(1L, request))
                .isInstanceOf(BusinessException.class)
                .satisfies(ex -> assertThat(((BusinessException) ex).getErrorCode())
                        .isEqualTo(ErrorCode.ZGID_EXISTS));
        verify(userMapper, never()).updateProfile(any());
    }
}
