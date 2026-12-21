/**
 * CLI 工具目录（静态数据）：新增/下线命令行工具时更新此数组。
 * 页面 `/cli` 只做展示，不依赖后端；完整命令与选项参考收在开发者文档 `/developers`。
 */
export type CliCommandItem = {
  command: string;
  description: string;
};

export type CliToolItem = {
  id: string;
  name: string;
  icon: string;
  categoryLabel: string;
  description: string;
  packageName: string;
  commandName: string;
  runtime: string;
  installCommand: string;
  commands: CliCommandItem[];
  docsPath?: string;
  npmUrl?: string;
  repoUrl?: string;
};

export const CLI_TOOLS: CliToolItem[] = [
  {
    id: "zhiguang-cli",
    name: "知光 CLI",
    icon: "⌨️",
    categoryLabel: "内容发布与检索",
    description: "在终端登录、检索、阅读、发布与管理知光内容，直接调用知光 HTTP API；文章以本地 Markdown 文件为源。",
    packageName: "zhiguang-cli",
    commandName: "zg",
    runtime: "Node.js ≥ 18",
    installCommand: "npm install -g zhiguang-cli",
    commands: [
      { command: "zg login", description: "密码或验证码登录，登录态按 API 地址保存" },
      { command: "zg feed", description: "查看首页知文流，支持分页与价格筛选" },
      { command: "zg search <关键词>", description: "搜索知文，支持标签、价格筛选与翻页" },
      { command: "zg detail <文章ID>", description: "查看知文详情，支持 --json" },
      { command: "zg markdown <文章ID>", description: "输出公开知文 Markdown 原文" },
      { command: "zg publish <文件>", description: "预览或发布文章，支持 .md / .txt / .html 等格式" },
      { command: "zg mine", description: "查看我发布的文章，支持分页与 --json" },
      { command: "zg sites [关键词]", description: "搜索或筛选站点导航，支持 --category" }
    ],
    docsPath: "/developers",
    npmUrl: "https://www.npmjs.com/package/zhiguang-cli",
    repoUrl: "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/zhiguang_cli"
  }
];
