import type { SVGProps } from "react";

export type IconProps = SVGProps<SVGSVGElement>;

const createIcon = (path: JSX.Element) => (props: IconProps) => (
  <svg
    width={props.width ?? 24}
    height={props.height ?? 24}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    {path}
  </svg>
);

export const HomeIcon = createIcon(
  <>
    <path d="M3.6 10.3 11.1 3.8a1.3 1.3 0 0 1 1.7 0l7.6 6.5" />
    <path d="M5.5 9.5V19a1 1 0 0 0 1 1h10.9a1 1 0 0 0 1-1v-9.4" />
    <path d="M9.5 20V13h5v7" />
  </>
);

export const SearchIcon = createIcon(
  <>
    <circle cx="10.6" cy="10.6" r="5.8" />
    <path d="m16.2 16.2 4.2 4.2" />
  </>
);

export const CreateIcon = createIcon(
  <>
    <path d="M5.5 19v-5.1a2 2 0 0 1 2-2h3.3" />
    <path d="M5.5 19h4.6" />
    <path d="M13.6 5.4c.8-.8 2-.8 2.8 0l1.7 1.7c.8.8.8 2 0 2.8L12 15l-3.4.9.9-3.4z" />
  </>
);

export const StudyIcon = createIcon(
  <>
    <path d="M4 7.5 12 4l8 3.5-8 3.6z" />
    <path d="m6.8 16.4 5.2-2.2 5.2 2.2M20 7.6V16" />
    <path d="m4 7.6 0 8.4a2 2 0 0 0 1.2 1.8l5.6 2.4" />
  </>
);

export const ProfileIcon = createIcon(
  <>
    <circle cx="12" cy="8.3" r="3.2" />
    <path d="M6.2 19.6a6.6 6.6 0 0 1 11.6 0" />
  </>
);

export const SparkIcon = createIcon(
  <>
    <path d="m12 2.8 1.5 4.6h4.9l-3.9 2.9 1.4 4.7L12 12.7 8.1 15l1.4-4.7-3.9-2.9h4.9z" />
  </>
);

export const ArrowRightIcon = createIcon(
  <>
    <path d="m10 7 5 5-5 5" />
    <path d="M5 12h10" />
  </>
);

export const ChatBubbleIcon = createIcon(
  // 原始气泡绘制在画布下半部（y 7.4~21），整体平移到 24x24 的视觉中心
  <g transform="translate(0.2 -2.2)">
    <path d="M5.2 17.8 4 21l3.6-1.1a8.7 8.7 0 0 0 4.2 1.1c4.5 0 8.2-3 8.2-6.8s-3.7-6.8-8.2-6.8-8.2 3-8.2 6.8c0 1.3.5 2.6 1.6 3.6z" />
    <path d="M8.6 14h.1M12 14h.1M15.4 14h.1" />
  </g>
);

export const CloseIcon = createIcon(
  <>
    <path d="m7 7 10 10" />
    <path d="M17 7 7 17" />
  </>
);

export const MinimizeIcon = createIcon(
  <path d="M6.5 12h11" />
);

export const HeartIcon = createIcon(
  <>
    <path d="M12 19c-4.8-2.7-7.5-5.6-7.5-9a4.5 4.5 0 0 1 8.2-2.4h.6A4.5 4.5 0 0 1 19.5 10c0 3.4-2.7 6.3-7.5 9z" />
  </>
);

export const ProposalIcon = createIcon(
  <>
    <path d="M8 4.5h8a1.5 1.5 0 0 1 1.5 1.5v13l-3-1.8-2.5 1.8L9.5 17.2 6.5 19V6A1.5 1.5 0 0 1 8 4.5z" />
    <path d="M9.5 8.5h5M9.5 11.5h5M9.5 14.5h3" />
  </>
);

export const ShoppingBagIcon = createIcon(
  <>
    <path d="M6.5 8.5h11l-.9 10.2a1.5 1.5 0 0 1-1.5 1.3H8.9a1.5 1.5 0 0 1-1.5-1.3z" />
    <path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" />
  </>
);

export const BookmarkIcon = createIcon(
  <>
    <path d="M7.5 4h9a1 1 0 0 1 1 1v14l-5.5-3.5L6.5 19V5a1 1 0 0 1 1-1z" />
  </>
);

export const GlobeIcon = createIcon(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M3.6 9h16.8M3.6 15h16.8" />
    <path d="M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
  </>
);

export const ExternalLinkIcon = createIcon(
  <>
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" />
    <line x1="10" y1="14" x2="21" y2="3" />
  </>
);

// 接口文档入口：左右花括号 + 斜杠，暗示 API / 代码契约
export const ApiIcon = createIcon(
  <>
    <path d="M9 4.5 4.5 12 9 19.5" />
    <path d="m15 4.5 4.5 7.5L15 19.5" />
    <path d="M13.4 4.8 10.6 19.2" />
  </>
);

// 开发者文档入口（CLI / MCP）：插头与连接线
export const McpIcon = createIcon(
  <>
    <path d="M9 3.5V7M15 3.5V7" />
    <path d="M7.5 7h9v3.5a4.5 4.5 0 0 1-9 0z" />
    <path d="M12 15v2.5a3 3 0 0 0 3 3h2" />
  </>
);

// CLI 入口：终端提示符
export const TerminalIcon = createIcon(
  <>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="m7 9 3 3-3 3" />
    <path d="M12.5 15H17" />
  </>
);

// GitHub mark from Primer Octicons (mark-github-24).
export const GitHubIcon = (props: IconProps) => (
  <svg width={24} height={24} viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943"/>
  </svg>
);
