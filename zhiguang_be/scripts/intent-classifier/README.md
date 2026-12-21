# 意图分类模型（已迁移）

本目录的意图分类数据、脚本与 FastAPI 服务已解耦到独立仓库：

**https://github.com/Crazy-ChenMiLin/llm**

- 服务：zhiguang-llm（FastAPI），提供本地 BGE-small + 1-NN 意图分类、magpie 中转站 LLM 分类与 Chat Completions 代理
- 模型权重不提交 git，放在独立仓库的 `models/`（或部署时挂载）
- 站点开发与后端接入说明见独立仓库 README
