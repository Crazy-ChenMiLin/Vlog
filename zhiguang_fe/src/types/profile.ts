export type Gender = "MALE" | "FEMALE" | "OTHER" | "UNKNOWN";

/**
 * 资料更新请求（PATCH /api/v1/profile）。
 *
 * 严格对齐后端 `ProfilePatchRequest`：后端没有 `phone` / `email` 字段，
 * 多传只会被 Jackson 当未知属性忽略——只传这些字段时整单会变成空请求并返回
 * 400「未提交任何更新字段」。手机号/邮箱改绑需走验证码流程，不在本接口范围。
 */
export type ProfileUpdateRequest = {
  nickname?: string;
  bio?: string;
  zgId?: string;
  gender?: Gender;
  birthday?: string; // ISO 日期或 yyyy-MM-dd 字符串
  school?: string;
  tagJson?: string; // 字符串化的标签数组，例如 "[\"Java\",\"后端\"]"
};

export type ProfileResponse = {
  id: number;
  nickname: string;
  avatar?: string | null;
  bio?: string;
  zgId?: string;
  gender?: Gender;
  birthday?: string;
  school?: string;
  email?: string;
  phone?: string;
  tagJson?: string;
};
