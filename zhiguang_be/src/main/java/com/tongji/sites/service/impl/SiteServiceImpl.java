package com.tongji.sites.service.impl;

import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.sites.api.dto.SiteCategoryResponse;
import com.tongji.sites.api.dto.SiteItemResponse;
import com.tongji.sites.api.dto.SiteListResponse;
import com.tongji.sites.enums.SiteCategory;
import com.tongji.sites.service.SiteService;
import org.springframework.stereotype.Service;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * 站点导航服务：目录内置在代码中（纯静态数据），按关键词过滤并计算分类数量。
 */
@Service
public class SiteServiceImpl implements SiteService {

    private static final List<SiteItemResponse> CATALOG = List.of(
            new SiteItemResponse(
                    "web", "知光社区", "web.chenmilin.xyz", "https://web.chenmilin.xyz", "✨",
                    "portal", "知识社区", "current", "当前站点",
                    "当前所在的知识分享社区，支持瀑布流排版、RAG 知识检索与技术卡片互动。"
            ),
            new SiteItemResponse(
                    "note", "Note 知识与记忆看板", "note.chenmilin.xyz", "https://note.chenmilin.xyz", "📓",
                    "portal", "知识看板", "online", "在线运行",
                    "个人专属双链笔记与记忆中枢，无缝聚合 Obsidian 知识写作活动与 Anki 间隔重复复习数据追踪。"
            ),
            new SiteItemResponse(
                    "svg", "SVG → MP4 · 抖音竖版生成器", "svg.chenmilin.xyz", "https://svg.chenmilin.xyz", "🎬",
                    "tools", "创作工具", "online", "在线运行",
                    "SVG 动画一键渲染转换为 1080×1920 抖音竖版高清视频，内置推近、拉远、斜向漂移等运镜动效，提供同一套接口本地与云端通用渲染。"
            ),
            new SiteItemResponse(
                    "openlist", "OpenList 云盘共享", "openlist.chenmilin.xyz", "https://openlist.chenmilin.xyz", "📂",
                    "cloud", "云盘存储", "online", "在线运行",
                    "基于韩国云与天翼云盘搭建的公开文件共享中心，海量资源支持在线浏览与高速下载。"
            ),
            new SiteItemResponse(
                    "ai", "ChenMiLin AI 助手", "ai.chenmilin.xyz", "https://ai.chenmilin.xyz", "🤖",
                    "ai", "人工智能", "online", "在线运行",
                    "个人部署的大模型智能对话平台，支持多轮深度对话、技术答疑与代码生成辅助。"
            ),
            new SiteItemResponse(
                    "job", "Get Jobs · 求职投递助手", "job.chenmilin.xyz", "https://job.chenmilin.xyz", "💼",
                    "tools", "求职工具", "online", "在线运行",
                    "自动化求职投递工作台，聚合 Boss 直聘、猎聘、51job 与智联招聘，支持 AI 岗位匹配、智能过滤与投递通知。"
            ),
            new SiteItemResponse(
                    "approval", "飞书审批工作台", "approval.chenmilin.xyz", "https://approval.chenmilin.xyz", "📋",
                    "tools", "协同办公", "online", "在线运行",
                    "自动化业务审批控制台，深度对接飞书工作流，实现流程快速流转与移动化审批。"
            ),
            new SiteItemResponse(
                    "wps", "WPS 自动审批控制台", "wpsauto-approval.chenmilin.xyz", "https://wpsauto-approval.chenmilin.xyz", "📑",
                    "tools", "协同办公", "online", "在线运行",
                    "专为金山 WPS 文档与表格打造的自动化审批流，支持多表数据联动与自动回填。"
            ),
            new SiteItemResponse(
                    "cookie", "Cookie Hub 凭据中枢", "cookie.chenmilin.xyz", "https://cookie.chenmilin.xyz", "🔐",
                    "service", "系统服务", "online", "在线运行",
                    "基于 Cloudflare 的中央凭据调度与管理中枢，保障跨服务自动化安全联动与刷新。"
            ),
            new SiteItemResponse(
                    "blog", "个人技术博客", "blog.chenmilin.xyz", "https://blog.chenmilin.xyz", "📝",
                    "portal", "博客门户", "online", "持续更新",
                    "站长个人技术沉淀博客，记录分布式架构演进、中间件实战调优与全栈开发心得。"
            ),
            new SiteItemResponse(
                    "vpn", "VPN 专用网络控制台", "vpn.chenmilin.xyz", "https://vpn.chenmilin.xyz", "🌐",
                    "service", "系统服务", "online", "运行中",
                    "个人专用网络访问节点与连接控制台，保障远程主机与内网资源的安全互联。"
            )
    );

    @Override
    public SiteListResponse listSites(String query, String category) {
        SiteCategory selected = SiteCategory.fromKey(category)
                .orElseThrow(() -> new BusinessException(ErrorCode.BAD_REQUEST,
                        "不支持的站点分类：" + (category == null ? "" : category.trim())));
        String keyword = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);

        List<SiteItemResponse> queryMatched = CATALOG.stream()
                .filter(item -> matchesQuery(item, keyword))
                .toList();

        List<SiteCategoryResponse> categories = Arrays.stream(SiteCategory.values())
                .map(cat -> new SiteCategoryResponse(
                        cat.key(),
                        cat.label(),
                        cat.icon(),
                        cat == SiteCategory.ALL
                                ? queryMatched.size()
                                : queryMatched.stream().filter(item -> item.category().equals(cat.key())).count()
                ))
                .toList();

        List<SiteItemResponse> items = queryMatched.stream()
                .filter(item -> selected == SiteCategory.ALL || item.category().equals(selected.key()))
                .toList();

        return new SiteListResponse(categories, items, items.size());
    }

    private boolean matchesQuery(SiteItemResponse item, String keyword) {
        if (keyword.isEmpty()) {
            return true;
        }
        return containsIgnoreCase(item.id(), keyword)
                || containsIgnoreCase(item.name(), keyword)
                || containsIgnoreCase(item.domain(), keyword)
                || containsIgnoreCase(item.description(), keyword)
                || containsIgnoreCase(item.categoryLabel(), keyword);
    }

    private boolean containsIgnoreCase(String value, String keyword) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(keyword);
    }
}
