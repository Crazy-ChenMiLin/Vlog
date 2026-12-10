package com.tongji.user.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import com.tongji.user.domain.User;
import java.util.List;

@Mapper
public interface UserMapper {

    User findByPhone(@Param("phone") String phone);

    User findByEmail(@Param("email") String email);

    User findByGithubId(@Param("githubId") String githubId);

    User findByCampusId(@Param("campusId") String campusId);

    boolean existsByPhone(@Param("phone") String phone);

    boolean existsByEmail(@Param("email") String email);

    void insert(User user);

    /** 兼容旧列：绑定第三方身份时补齐 users.github_id / users.campus_id（已有值不覆盖）。 */
    void updateOAuthBindingIfAbsent(@Param("id") Long id,
                                    @Param("githubId") String githubId,
                                    @Param("campusId") String campusId);

    User findById(@Param("id") Long id);

    /** 查询持久化角色（旧库可能还没有 role 列，调用方需容错）。 */
    String findRoleById(@Param("id") Long id);

    void updatePassword(@Param("id") Long id, @Param("passwordHash") String passwordHash);

    void updateProfile(User user);

    boolean existsByZgIdExceptId(@Param("zgId") String zgId, @Param("excludeId") Long excludeId);

    List<User> listByIds(@Param("ids") List<Long> ids);
}
