# zhiguang 项目开发规范（AI 编码必读）

> 适用范围：`zhiguang_be`（Spring Boot 后端）与 `zhiguang_fe`（前端）。
> 开发新模块、修改现有模块、新增或修改 HTTP 接口时，必须遵守本文件。
> 事后质检另有《JAVA架构命名规范skills.md》审查 skill（Obsidian），本文件是开发时的事前约束。

## 一、后端新模块包结构（固定模板）

按业务模块分包，模块内部固定分层。根包 `com.tongji.<module>/`：

```
com.tongji.<module>/
├── api/                        # 控制层：Controller 只做参数校验、鉴权信息提取、调 Service、组装返回
│   ├── XxxController.java
│   └── dto/
│       ├── XxxCreateRequest.java     # 入参（带 @Valid 校验注解），独立类，不内嵌在 Controller
│       └── XxxCreateResponse.java    # 出参
├── service/
│   ├── XxxService.java               # 接口
│   └── impl/
│       └── XxxServiceImpl.java       # 业务逻辑：限流、状态流转、报文/正文组装都在这层
├── mapper/                     # MyBatis Mapper 接口（有库表时）
├── model/                      # 数据库对象，和表一一对应；只在 service/mapper 层使用，不返回给前端
├── config/
│   └── XxxProperties.java      # @ConfigurationProperties 配置类
├── enums/
│   └── XxxEnum.java            # 状态/类型→语义（如 GitHub label）的映射用枚举，不写散落 switch
├── constant/
│   └── XxxConstant.java        # Redis key 前缀、TTL、魔法值；final 类 + 私有构造
├── external/
│   └── XxxClient.java          # 第三方 HTTP/RPC 调用；Client 供 Service 调用，Controller 不感知
└── evaluator/                  # 纯算分、无状态、无副作用的计算器（可选，有大量计算逻辑时建）
```

正面案例：`com.tongji.feedback`（已按此标准改造，可对照参考）。

## 二、硬性规则

1. **调用方向单向**：`Controller → Service → Mapper/External`。Controller 禁止 import mapper、
   禁止直接操作 Redis/第三方客户端；Mapper 不许反向调 Service。
2. **Controller 不写业务逻辑**：限流、状态判断、报文拼接、类型映射一律放 `ServiceImpl`。
3. **对象职责**：入参用 `Request`，出参用 `Response`；数据库对象（model/entity）不出
   service/mapper 层，返回前端一律转 Response；Service 返回给 Controller 的中间数据用 `DTO`。
4. **类名后缀见名知意**：Controller / Service / ServiceImpl / Mapper / Request / Response /
   DTO / Enum / Config / Properties / Constant / Client / Evaluator / Listener / Handler / Assembler。
5. **方法名**小驼峰、动词开头：查询 `get/query/list/count`，新增 `create/add/save`，
   修改 `update`，删除 `delete/remove`，布尔返回 `is/has/can`。
6. **包名全小写**，无下划线、无大写、无数字后缀。
7. **复用优先**：限流、缓存、工具类先找 `common` / `limit` / `cache` 包，能复用不重写；
   新的跨模块公共能力沉到 `common`。

## 三、接口文档（完成后必须写，不是可选项）

**新增或修改任何 HTTP 接口后，必须同步更新两处文档：**

| 文档 | 路径 | 定位 |
| --- | --- | --- |
| 后端（契约源头） | `zhiguang_be/docs/API interface/API接口文档_<模块名>.md` | 完整契约：路径、鉴权、字段、校验规则、全部错误码、服务端行为、curl 示例 |
| 前端（对接视角） | `zhiguang_fe/docs/API interface/API接口文档_<模块名>.md` | 前端怎么用：字段映射、校验规则镜像、错误处理与提示文案、联调注意事项 |

规则：

1. **后端文档是唯一契约源头**。前端文档头部标注契约出处，内容冲突时以后端为准。
2. **只写增量**：新模块新建 `<模块名>` 文件；已有模块改接口，在对应文件追加/修改小节，不整篇重写。
3. **格式沿用现有文档**：方法与路径 → 请求体 JSON → 响应体 JSON → 字段含义 → 可能错误 → curl 示例。
4. 错误响应体统一为 `{"code": "<错误码或状态码>", "message": "<提示>"}`（见 `GlobalExceptionHandler`）。

### 后端文档单接口模板

```markdown
## <接口名>

- 方法与路径：`POST /api/v1/<模块>/...`
- 鉴权：需要 Bearer 令牌 / 公开
- 请求体（JSON）：
- 响应体（JSON，200）：
- 字段含义：
- 可能错误：
- 示例：（curl）
```

### 前端文档单接口模板

```markdown
## <接口名>

- 契约源头：zhiguang_be/docs/API interface/API接口文档_<模块名>.md#<接口小节>
- 调用方式：（请求头、请求体构造）
- 前端校验镜像：（提交前本地校验规则，与后端一致）
- 错误处理：（每个错误码对应的 UI 行为/提示文案）
- 联调注意：（幂等、时序、边界）
```

## 四、完成定义（DoD）

一个新模块/新接口算完成，必须同时满足：

1. 包结构符合第一节模板，命名符合第二节规则；
2. 分层干净：Controller 无业务逻辑、无跨层调用、无数据库对象泄露；
3. `mvn compile` 通过；
4. 第三节的 **两处 API 文档均已更新**（缺一不算完成）。
