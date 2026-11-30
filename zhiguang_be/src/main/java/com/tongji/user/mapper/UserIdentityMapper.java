package com.tongji.user.mapper;

import com.tongji.user.domain.UserIdentity;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 第三方身份绑定表访问。
 */
@Mapper
public interface UserIdentityMapper {

    /** 按渠道 + openid 查绑定关系。 */
    UserIdentity findByProviderAndOpenId(@Param("provider") String provider, @Param("openId") String openId);

    /** 查用户绑定的全部渠道。 */
    List<UserIdentity> findByUserId(@Param("userId") Long userId);

    /** 新增绑定。 */
    void insert(UserIdentity identity);

    /** 刷新原始资料。 */
    void updateRawProfile(@Param("provider") String provider,
                          @Param("openId") String openId,
                          @Param("rawProfile") String rawProfile);
}
