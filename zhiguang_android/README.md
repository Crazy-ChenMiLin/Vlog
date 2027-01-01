# 知光 Android · 安装体验版

Android 8.0+。应用内打开现有知光站点，复用现有账号、页面和后端。它不内置离线内容、Agent 引擎、Anki 接口或新的后端服务。

## 从 GitHub Actions 获取 APK

[知光 Android · 构建 APK](../.github/workflows/android-apk.yml) 会在涉及 Android 模块或工作流的 PR、合入 `main` 的相应变更上运行，也可在 Actions 手动触发。流水线依次执行单元测试、Lint、打包和 APK 签名验证，不部署知光网站。

在 GitHub Actions 打开成功的运行，从 **Artifacts** 下载 `zhiguang-android-debug-<运行号>`，解压得到 APK 和 SHA-256 校验文件。产物保留 14 天，按仓库访问权限下载。

> 目前是调试体验包。GitHub 临时 runner 与本地构建不共用调试签名，连续两次 CI 产物也可能使用不同证书。若系统拒绝覆盖，先卸载旧体验版再安装（会清除 App 登录态）；需要稳定覆盖升级时应另外配置长期保管的发行签名。

## 安装和试用

1. 在手机上打开解压出的 `zhiguang-android-debug.apk`，按 Android 提示允许当前来源安装（仅对可信 APK 开启）。如系统要求更新 Android System WebView，请先更新。
2. 打开「知光」，确认首页能加载；用现有知光账号登录并打开「我的账户」。浏览器里的登录态不会自动带到 App。
3. 打开一篇文章、返回列表；有需要时试用知识创作和系统文件选择器。测试发布时请用草稿，避免误发公开文章。
4. 关闭并重开 App，检查登录态；断网时应出现重试入口。普通外站链接交给浏览器，首版不保证第三方网页登录回跳或需要 WebView 登录态的下载。

## 本地构建

JDK 17+、Android SDK 34。设置 `ANDROID_HOME`（或本地 `local.properties` 的 `sdk.dir`），在本目录运行：

```powershell
.\gradlew.bat testDebugUnitTest lintDebug assembleDebug
```

输出 `app/build/outputs/apk/debug/app-debug.apk`。默认打开 `https://web.chenmilin.xyz`；测试构建可通过 `-PzhiguangApi=https://staging.example.org` 指定另一个 HTTPS 站点。体验版使用调试签名；公开发行应使用长期保管的发布签名。

## 后续

等安装、登录、阅读这条链路在真机上确认后，再独立新增 Android AnkiDroid 集成与明确的写卡确认界面。不把通用 Android 接口开放给网页脚本。
