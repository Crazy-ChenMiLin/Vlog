# 第三方登录（配置化 OAuth / OIDC）

登录渠道采用**策略模式**：每种登录方式实现 `LoginChannelService`，`AuthService` 按渠道 key 路由，
认证成功后统一签发令牌、写审计日志。渠道分两类：

| 类型 | 谁来实现 | 适用场景 |
| --- | --- | --- |
| 代码实现 | `authservice/impl/*`（如校园 PKCE） | 流程特殊：PKCE、id_token 验签、多步换取 |
| 配置驱动 | `authservice/impl/ConfigurableOAuthChannelServiceImpl` + `auth.oauth.providers.<key>` | 标准 OAuth2 / OIDC：授权码 → token → 用户信息 |

配置驱动的渠道由 `ConfigurableOAuthChannelServiceImpl` 统一处理，GitHub、Cloudflare Access、Google 都走这条路。

包结构（接口与实现分离）：

```text
auth/
├── authservice/
│   ├── LoginChannelService.java        # 策略接口
│   ├── OAuthChannelService.java        # 子接口：额外提供授权链接
│   ├── OAuthChannelRegistry.java       # 注册表接口
│   └── impl/
│       ├── PasswordLoginChannelServiceImpl.java
│       ├── CampusLoginChannelServiceImpl.java
│       ├── ConfigurableOAuthChannelServiceImpl.java
│       └── OAuthChannelRegistryImpl.java
├── config/OAuthProviderProperties.java # 渠道配置模型
├── pojo/dto/RemoteOAuthUser.java       # 渠道无关的用户信息 DTO
└── api/OAuthController.java            # 通用接口
```

## 一、新增一家登录方式（以 QQ 为例）

1. 在 `application.yml` 的 `auth.oauth.providers` 下加一段：

```yaml
auth:
  oauth:
    providers:
      qq:
        name: QQ 登录
        icon: qq
        client-id: ${QQ_APP_ID:}
        client-secret: ${QQ_APP_KEY:}
        redirect-uri: https://web.chenmilin.xyz/oauth/callback/qq
        authorize-uri: https://graph.qq.com/oauth2.0/authorize
        token-uri: https://graph.qq.com/oauth2.0/token
        userinfo-uri: https://graph.qq.com/user/get_user_info
        scope: get_user_info
        token-response-format: form
        token-params:
          fmt: json
        authorize-params:
          response_type: code
        user:
          id: openid
          nickname: nickname
          avatar: figureurl_qq_2
          username: nickname
```

2. 配好环境变量（`QQ_APP_ID` / `QQ_APP_KEY`），重启后端。

3. 前端不用改：登录页调 `GET /api/v1/auth/oauth/providers`，会自动多出一个按钮。

QQ 的特殊点：token 返回是 `access_token=xxx&expires_in=...` 形式，所以 `token-response-format` 用 `form`；
`openid` 需要再调一次 `https://graph.qq.com/oauth2.0/me` 才能拿到——这种情况建议写一个专门的渠道实现
（参照校园渠道），配置化模板只覆盖「token 里直接带用户信息」的场景。

## 二、Cloudflare Access（已接入）

Cloudflare Zero Trust 可以作为 OIDC 身份提供方，把 Google / GitHub / 邮箱验证码等统一收口到 CF 这边。

### 1) 在 Cloudflare 后台建应用

1. Zero Trust → Access → Applications → **Add an application** → **SaaS**
2. 填应用名（如 `知光`），选择 **OIDC**，Redirect URL 填：
   `https://web.chenmilin.xyz/oauth/callback/cloudflare`
3. 保存后拿到 **Client ID** / **Client Secret**，记下团队域名 `<team>.cloudflareaccess.com`
4. 在 Access → Policies 里配置允许登录的身份（邮箱域名、Google、GitHub 等）

### 2) 配环境变量

```bash
CF_ACCESS_TEAM=your-team                       # 只要前缀，不含 .cloudflareaccess.com
CF_ACCESS_CLIENT_ID=xxxxx
CF_ACCESS_CLIENT_SECRET=xxxxx
CF_ACCESS_REDIRECT_URI=https://web.chenmilin.xyz/oauth/callback/cloudflare
```

OIDC 端点由模板拼出来（`application.yml` 里已写好）：

| 用途 | 地址 |
| --- | --- |
| 授权 | `https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client_id>/authorization` |
| 换 token | `.../oidc/<client_id>/token` |
| 用户信息 | `.../oidc/<client_id>/userinfo` |

### 3) 数据流

```
前端点击按钮 → GET /api/v1/auth/oauth/cloudflare/login-url
            → 跳 CF 授权页 → 用户完成 CF 登录
            → 回调 /oauth/callback/cloudflare?code=..&state=..
            → GET /api/v1/auth/oauth/cloudflare/callback
            → 换 token → 拉 userinfo（sub/email/name）
            → user_identity 查/建本地用户 → 签发知光 JWT
```

## 三、接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/auth/oauth/providers` | 已启用渠道列表，前端渲染按钮用 |
| GET | `/api/v1/auth/oauth/{provider}/login-url` | 返回授权页地址（带一次性 state） |
| GET | `/api/v1/auth/oauth/{provider}/callback?code=&state=` | 完成登录，返回与密码登录一致的令牌 |

老的 `/api/v1/auth/github/**`、`/api/v1/auth/campus/**` 保留兼容，行为等价。

`state` 存在 Redis（`oauth:state:<provider>:<state>`，10 分钟），回调时一次性消费，防 CSRF。

## 四、数据库

新增 `user_identity` 表（`docs/sql/add_user_identity.sql`）：

| 列 | 说明 |
| --- | --- |
| `user_id` | 本地用户 ID |
| `provider` | 渠道 key |
| `open_id` | 第三方唯一标识（GitHub id / OIDC sub / QQ openid） |
| `union_id` | 跨应用唯一标识，可空 |
| `raw_profile` | 原始资料 JSON，排查用 |

唯一键 `(provider, open_id)`。老数据的 `users.github_id` / `users.campus_id` 会在升级脚本里回填，
`users` 上这两列暂时保留（其它模块仍可能读），绑定新渠道时会顺手补齐。

**上线顺序**：先执行 `add_user_identity.sql`，再部署后端；否则第三方登录会因为缺表失败。

## 五、自定义渠道的扩展点

- 只想改字段名 / 端点 → 改 `auth.oauth.providers`。
- 需要 PKCE、JWT 验签、两步换 openid → 写一个 `@Service` 实现 `OAuthChannelService`，
  注册表会优先使用代码实现，同名配置项会被忽略。
- 想控制按钮顺序 → 用 `auth.oauth.providers` 的书写顺序（`LinkedHashMap` 保序）。
