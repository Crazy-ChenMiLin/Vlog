import { expect, test, type BrowserContext, type Route } from "@playwright/test";

type UserProfile = {
  id: string;
  nickname: string;
  email: string;
  phone: string | null;
  avatar: string | null;
  bio: string | null;
  zgId: string | null;
  gender: string | null;
  birthday: string | null;
  school: string | null;
  tagJson: string;
};

type PostRecord = {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  tags: string[];
  visible: "public" | "private";
  status: "draft" | "published";
  contentObjectKey: string | null;
  publishTime: string | null;
};

type ListingRecord = {
  id: string;
  postId: string;
  sellerId: string;
  priceFen: number | null;
  totalStock: number | null;
  status: "UNLISTED" | "ON_SALE" | "OFF_SALE";
};

type ApplyRecord = {
  id: string;
  listingId: string;
  requestedPriceFen: number;
  requestedTotalStock: number | null;
  applyReason: string;
  attachmentUrl: string;
  status: "PENDING_NOTIFY" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  rejectReason: string | null;
  createdAt: string;
  updatedAt: string;
};

type OrderRecord = {
  id: string;
  orderNo: string;
  listingId: string;
  postId: string;
  buyerId: string;
  sellerId: string;
  amountFen: number;
  status: "PENDING_PAYMENT" | "PAID" | "CLOSED";
  purchaseUrl: string | null;
  purchaseQrCode: string | null;
  alipayTradeNo: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
};

type PipelineState = {
  seq: number;
  paymentSettled: boolean;
  ossObjects: Map<string, string>;
  posts: Map<string, PostRecord>;
  listings: Map<string, ListingRecord>;
  applies: ApplyRecord[];
  orders: OrderRecord[];
  entitlements: Set<string>;
};

const AUTHOR: UserProfile = {
  id: "1001",
  nickname: "全链路作者",
  email: "author@pipeline.local",
  phone: null,
  avatar: null,
  bio: null,
  zgId: null,
  gender: null,
  birthday: null,
  school: null,
  tagJson: "[]"
};

const BUYER: UserProfile = {
  id: "1002",
  nickname: "全链路买家",
  email: "buyer@pipeline.local",
  phone: null,
  avatar: null,
  bio: null,
  zgId: null,
  gender: null,
  birthday: null,
  school: null,
  tagJson: "[]"
};

const AUTHOR_TOKEN = "pipeline-author-access-token";
const BUYER_TOKEN = "pipeline-buyer-access-token";

const APPROVAL_LABELS: Record<ApplyRecord["status"], string> = {
  PENDING_NOTIFY: "待提交审核",
  PENDING_APPROVAL: "审核中",
  APPROVED: "已通过",
  REJECTED: "已拒绝"
};

const LISTING_LABELS: Record<ListingRecord["status"], string> = {
  UNLISTED: "未上架",
  ON_SALE: "在售",
  OFF_SALE: "已停售"
};

const ORDER_LABELS: Record<OrderRecord["status"], string> = {
  PENDING_PAYMENT: "待支付",
  PAID: "已支付",
  CLOSED: "已关闭"
};

const MOCK_QR_DATA_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#fff"/><rect x="20" y="20" width="80" height="80" fill="#191817"/></svg>'
  );

const jsonResponse = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify(body)
  });

const resolveUserByAuthHeader = (authHeader: string | undefined): UserProfile | null => {
  if (!authHeader) return null;
  if (authHeader.includes(AUTHOR_TOKEN)) return AUTHOR;
  if (authHeader.includes(BUYER_TOKEN)) return BUYER;
  return null;
};

const seedAuthenticatedSession = async (
  context: BrowserContext,
  user: UserProfile,
  accessToken: string
) => {
  await context.addInitScript(
    ({ seededUser, token }) => {
      localStorage.setItem(
        "zhiguang_auth_tokens",
        JSON.stringify({
          accessToken: token,
          refreshToken: `refresh-${token}`,
          expiresAt: Date.now() + 3_600_000
        })
      );
      localStorage.setItem("zhiguang_current_user", JSON.stringify(seededUser));
    },
    { seededUser: user, token: accessToken }
  );
};

const installPipelineRouter = async (context: BrowserContext, state: PipelineState) => {
  await context.route("https://mock-oss.local/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "PUT" && url.pathname.startsWith("/put/")) {
      const objectKey = url.pathname.slice("/put/".length);
      state.ossObjects.set(objectKey, req.postData() ?? "");
      await route.fulfill({ status: 200, headers: { ETag: '"etag-mock-1"' }, body: "" });
      return;
    }
    if (req.method() === "GET" && url.pathname.startsWith("/signed/")) {
      const objectKey = url.pathname.slice("/signed/".length);
      const text = state.ossObjects.get(objectKey) ?? "";
      await route.fulfill({ status: 200, contentType: "text/markdown; charset=utf-8", body: text });
      return;
    }
    await route.fulfill({ status: 404, body: "Not Found" });
  });

  await context.route("**/api/v1/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const viewer = resolveUserByAuthHeader(req.headers()["authorization"]);
    const body = req.postData() ? JSON.parse(req.postData()!) : null;

    if (method === "GET" && path === "/api/v1/auth/me") {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      return jsonResponse(route, viewer);
    }

    if (method === "GET" && path === "/api/v1/market/notice-reads") {
      return jsonResponse(route, []);
    }

    if (method === "GET" && path === "/api/v1/market/listing-apply-lines/pending-count") {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const count = state.applies.filter(a => {
        const listing = state.listings.get(a.listingId);
        return (
          listing?.sellerId === viewer.id &&
          (a.status === "PENDING_NOTIFY" || a.status === "PENDING_APPROVAL")
        );
      }).length;
      return jsonResponse(route, { count });
    }

    if (method === "GET" && path === "/api/v1/market/application-rules") {
      return jsonResponse(route, { available: true, minPriceFen: 100, maxPriceFen: 100000 });
    }

    if (method === "POST" && path === "/api/v1/knowposts/drafts") {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const id = String(++state.seq);
      state.posts.set(id, {
        id,
        creatorId: viewer.id,
        title: "",
        description: "",
        tags: [],
        visible: "public",
        status: "draft",
        contentObjectKey: null,
        publishTime: null
      });
      return jsonResponse(route, { id });
    }

    if (method === "POST" && path === "/api/v1/storage/presign") {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const postId = String(body.postId);
      const ext = body.ext || ".md";
      const objectKey =
        body.scene === "knowpost_sale_attachment"
          ? `posts/${postId}/sale-attachments/00000000-0000-4000-8000-${String(++state.seq).padStart(12, "0")}${ext}`
          : `private/posts/${postId}/content/00000000-0000-4000-8000-${String(++state.seq).padStart(12, "0")}${ext}`;
      return jsonResponse(route, {
        objectKey,
        putUrl: `https://mock-oss.local/put/${objectKey}`,
        publicUrl: objectKey.startsWith("private/") ? null : `https://mock-oss.local/public/${objectKey}`,
        headers: { "Content-Type": body.contentType || "application/octet-stream" },
        expiresIn: 600
      });
    }

    const confirmMatch = path.match(/^\/api\/v1\/knowposts\/(\d+)\/content\/confirm$/);
    if (method === "POST" && confirmMatch) {
      const post = state.posts.get(confirmMatch[1]);
      if (!post) return jsonResponse(route, { message: "不存在" }, 404);
      post.contentObjectKey = body.objectKey;
      return route.fulfill({ status: 204, body: "" });
    }

    const patchPostMatch = path.match(/^\/api\/v1\/knowposts\/(\d+)$/);
    if (method === "PATCH" && patchPostMatch) {
      const post = state.posts.get(patchPostMatch[1]);
      if (!post) return jsonResponse(route, { message: "不存在" }, 404);
      if (body.title !== undefined) post.title = body.title;
      if (body.description !== undefined) post.description = body.description;
      if (body.tags !== undefined) post.tags = body.tags;
      if (body.visible !== undefined) post.visible = body.visible;
      return route.fulfill({ status: 204, body: "" });
    }

    const publishMatch = path.match(/^\/api\/v1\/knowposts\/(\d+)\/publish$/);
    if (method === "POST" && publishMatch) {
      const post = state.posts.get(publishMatch[1]);
      if (!post) return jsonResponse(route, { message: "不存在" }, 404);
      post.status = "published";
      post.publishTime = new Date().toISOString();
      return route.fulfill({ status: 204, body: "" });
    }

    const applyMatch = path.match(/^\/api\/v1\/knowposts\/(\d+)\/apply-lines$/);
    if (method === "POST" && applyMatch) {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const post = state.posts.get(applyMatch[1]);
      if (!post) return jsonResponse(route, { message: "知文不存在" }, 404);

      let listing = Array.from(state.listings.values()).find(l => l.postId === post.id);
      if (!listing) {
        listing = {
          id: String(++state.seq),
          postId: post.id,
          sellerId: post.creatorId,
          priceFen: null,
          totalStock: null,
          status: "UNLISTED"
        };
        state.listings.set(listing.id, listing);
      }

      const now = new Date().toISOString();
      const applyLine: ApplyRecord = {
        id: String(++state.seq),
        listingId: listing.id,
        requestedPriceFen: body.requestedPriceFen,
        requestedTotalStock: body.requestedTotalStock ?? null,
        applyReason: body.applyReason,
        attachmentUrl: body.attachmentUrl,
        status: "PENDING_APPROVAL",
        rejectReason: null,
        createdAt: now,
        updatedAt: now
      };
      state.applies.unshift(applyLine);
      return jsonResponse(route, applyLine);
    }

    if (method === "GET" && path === "/api/v1/market/listings/mine") {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const works = Array.from(state.posts.values())
        .filter(p => p.creatorId === viewer.id && p.status === "published")
        .map(p => {
          const listing = Array.from(state.listings.values()).find(l => l.postId === p.id) ?? null;
          const apply = listing ? state.applies.find(a => a.listingId === listing.id) ?? null : null;
          return {
            postId: p.id,
            title: p.title,
            visible: p.visible,
            publishTime: p.publishTime,
            listingStatus: listing?.status ?? null,
            listingStatusLabel: listing ? LISTING_LABELS[listing.status] : null,
            priceFen: listing?.priceFen ?? null,
            approvalStatus: apply?.status ?? null,
            approvalStatusLabel: apply ? APPROVAL_LABELS[apply.status] : null,
            rejectReason: apply?.rejectReason ?? null,
            requestedPriceFen: apply?.requestedPriceFen ?? null,
            canApply: apply === null || apply.status === "REJECTED"
          };
        });
      return jsonResponse(route, works);
    }

    if (method === "GET" && path === "/api/v1/market/listing-apply-lines") {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const approvalFilter = url.searchParams.get("approvalStatus") || "";
      const listingFilter = url.searchParams.get("listingStatus") || "";
      const keyword = (url.searchParams.get("keyword") || "").trim().toLowerCase();

      const items = state.applies
        .map(a => {
          const listing = state.listings.get(a.listingId)!;
          const post = state.posts.get(listing.postId)!;
          return {
            id: a.id,
            listingId: listing.id,
            postId: post.id,
            title: post.title,
            requestedPriceFen: a.requestedPriceFen,
            requestedTotalStock: a.requestedTotalStock,
            approvalStatus: a.status,
            approvalStatusLabel: APPROVAL_LABELS[a.status],
            rejectReason: a.rejectReason,
            listingStatus: listing.status,
            listingStatusLabel: LISTING_LABELS[listing.status],
            finalPriceFen: listing.priceFen,
            createdAt: a.createdAt,
            updatedAt: a.updatedAt,
            sellerId: listing.sellerId
          };
        })
        .filter(item => item.sellerId === viewer.id)
        .filter(item => (!approvalFilter || item.approvalStatus === approvalFilter))
        .filter(item => (!listingFilter || item.listingStatus === listingFilter))
        .filter(item => (!keyword || item.title.toLowerCase().includes(keyword)));

      return jsonResponse(route, { items, total: items.length, page: 1, size: 20 });
    }

    const listingStatusMatch = path.match(/^\/api\/v1\/market\/listings\/(\d+)\/status$/);
    if (method === "PATCH" && listingStatusMatch) {
      const listing = state.listings.get(listingStatusMatch[1]);
      if (!listing) return jsonResponse(route, { message: "商品不存在" }, 404);
      listing.status = body.status;
      return jsonResponse(route, {
        id: listing.id,
        postId: listing.postId,
        status: listing.status,
        updatedAt: new Date().toISOString()
      });
    }

    const detailMatch = path.match(/^\/api\/v1\/knowposts\/detail\/(\d+)$/);
    if (method === "GET" && detailMatch) {
      const post = state.posts.get(detailMatch[1]);
      if (!post) return jsonResponse(route, { message: "内容不存在" }, 404);
      const listing = Array.from(state.listings.values()).find(l => l.postId === post.id) ?? null;
      const paid = Boolean(listing && listing.status !== "UNLISTED");
      const isAuthor = viewer?.id === post.creatorId;
      const hasEntitlement = Boolean(
        paid && viewer && state.entitlements.has(`${viewer.id}:${post.id}`)
      );
      const canRead = isAuthor || (paid ? hasEntitlement : post.status === "published" && post.visible === "public");
      const applyLine = isAuthor && listing ? state.applies.find(a => a.listingId === listing.id) ?? null : null;

      return jsonResponse(route, {
        id: post.id,
        title: post.title,
        description: post.description,
        contentUrl: canRead && post.contentObjectKey ? `https://mock-oss.local/signed/${post.contentObjectKey}` : null,
        images: [],
        tags: post.tags,
        authorId: post.creatorId,
        authorAvatar: null,
        authorNickname: AUTHOR.nickname,
        authorTagJson: "[]",
        likeCount: 0,
        favoriteCount: 0,
        liked: false,
        faved: false,
        isTop: false,
        visible: post.visible,
        type: "image_text",
        publishTime: post.publishTime,
        canRead,
        hasEntitlement,
        canApply: isAuthor && post.status === "published" && post.visible === "public" && !paid,
        needsPrivateContent: false,
        listing: listing && (paid || isAuthor)
          ? {
              id: listing.id,
              postId: listing.postId,
              sellerId: listing.sellerId,
              priceFen: listing.priceFen,
              totalStock: listing.totalStock,
              status: listing.status
            }
          : null,
        applyLine
      });
    }

    const createOrderMatch = path.match(/^\/api\/v1\/market\/listings\/(\d+)\/order-lines$/);
    if (method === "POST" && createOrderMatch) {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const listing = state.listings.get(createOrderMatch[1]);
      if (!listing || listing.status !== "ON_SALE") {
        return jsonResponse(route, { message: "该知文当前不可购买" }, 409);
      }
      let order = state.orders.find(
        o => o.listingId === listing.id && o.buyerId === viewer.id && o.status === "PENDING_PAYMENT"
      );
      if (!order) {
        const id = String(++state.seq);
        order = {
          id,
          orderNo: `9000${id}`,
          listingId: listing.id,
          postId: listing.postId,
          buyerId: viewer.id,
          sellerId: listing.sellerId,
          amountFen: listing.priceFen ?? 0,
          status: "PENDING_PAYMENT",
          purchaseUrl: `https://mock-alipay.local/pay/${id}`,
          purchaseQrCode: MOCK_QR_DATA_URL,
          alipayTradeNo: null,
          expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          paidAt: null,
          createdAt: new Date().toISOString()
        };
        state.orders.unshift(order);
      }
      return jsonResponse(route, {
        orderNo: order.orderNo,
        listingId: order.listingId,
        amountFen: order.amountFen,
        status: order.status,
        purchaseUrl: order.purchaseUrl,
        purchaseQrCode: order.purchaseQrCode,
        expiresAt: order.expiresAt,
        hasEntitlement: false,
        paymentMessage: null
      });
    }

    const refreshOrderMatch = path.match(/^\/api\/v1\/market\/order-lines\/([^/]+)\/refresh$/);
    if (method === "POST" && refreshOrderMatch) {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const order = state.orders.find(o => o.orderNo === refreshOrderMatch[1] && o.buyerId === viewer.id);
      if (!order) return jsonResponse(route, { message: "订单不存在" }, 404);
      if (state.paymentSettled && order.status === "PENDING_PAYMENT") {
        order.status = "PAID";
        order.paidAt = new Date().toISOString();
        order.alipayTradeNo = `20261207220014${order.id}`;
        state.entitlements.add(`${order.buyerId}:${order.postId}`);
      }
      return jsonResponse(route, {
        orderNo: order.orderNo,
        listingId: order.listingId,
        amountFen: order.amountFen,
        status: order.status,
        purchaseUrl: order.status === "PENDING_PAYMENT" ? order.purchaseUrl : null,
        purchaseQrCode: order.status === "PENDING_PAYMENT" ? order.purchaseQrCode : null,
        expiresAt: order.expiresAt,
        hasEntitlement: order.status === "PAID",
        paymentMessage: order.status === "PAID" ? null : "暂未查询到付款记录"
      });
    }

    const readOrderMatch = path.match(/^\/api\/v1\/market\/order-lines\/([^/]+)$/);
    if (method === "GET" && readOrderMatch) {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const order = state.orders.find(o => o.orderNo === readOrderMatch[1] && o.buyerId === viewer.id);
      if (!order) return jsonResponse(route, { message: "订单不存在" }, 404);
      return jsonResponse(route, {
        orderNo: order.orderNo,
        listingId: order.listingId,
        amountFen: order.amountFen,
        status: order.status,
        purchaseUrl: order.purchaseUrl,
        purchaseQrCode: order.purchaseQrCode,
        expiresAt: order.expiresAt,
        hasEntitlement: order.status === "PAID",
        paymentMessage: null
      });
    }

    if (method === "GET" && path === "/api/v1/market/listing-order-lines") {
      if (!viewer) return jsonResponse(route, { message: "未登录" }, 401);
      const statusFilter = url.searchParams.get("status") || "";
      const keyword = (url.searchParams.get("keyword") || "").trim().toLowerCase();

      const items = state.orders
        .filter(o => o.buyerId === viewer.id)
        .map(o => {
          const post = state.posts.get(o.postId)!;
          const listing = state.listings.get(o.listingId)!;
          return {
            id: o.id,
            orderNo: o.orderNo,
            listingId: o.listingId,
            postId: o.postId,
            title: post.title,
            sellerId: o.sellerId,
            sellerNickname: AUTHOR.nickname,
            amountFen: o.amountFen,
            status: o.status,
            statusLabel: ORDER_LABELS[o.status],
            purchaseUrl: o.status === "PENDING_PAYMENT" ? o.purchaseUrl : null,
            purchaseQrCode: o.status === "PENDING_PAYMENT" ? o.purchaseQrCode : null,
            alipayTradeNo: o.alipayTradeNo,
            expiresAt: o.expiresAt,
            paidAt: o.paidAt,
            createdAt: o.createdAt,
            hasEntitlement: o.status === "PAID" || state.entitlements.has(`${viewer.id}:${o.postId}`),
            listingStatus: listing.status
          };
        })
        .filter(item => (!statusFilter || item.status === statusFilter))
        .filter(item => (
          !keyword ||
          item.title.toLowerCase().includes(keyword) ||
          item.orderNo.toLowerCase().includes(keyword)
        ));

      return jsonResponse(route, { items, total: items.length, page: 1, size: 20 });
    }

    if (method === "GET" && path === "/api/v1/comments") {
      // 前端 commentService.list 声明的就是 CommentItem[]，返回分页对象会让详情页 comments.map 直接崩
      return jsonResponse(route, []);
    }

    if (method === "GET" && path === "/api/v1/knowposts/feed") {
      return jsonResponse(route, { items: [], page: 1, size: 20, hasMore: false });
    }

    if (method === "GET" && path.startsWith("/api/v1/relations/")) {
      return jsonResponse(route, { following: false, followerCount: 0, followingCount: 0 });
    }

    return jsonResponse(route, { message: `Unhandled mock route: ${method} ${path}` }, 404);
  });
};

const approvePendingApplication = (state: PipelineState) => {
  const pending = state.applies.find(a => a.status === "PENDING_APPROVAL");
  if (!pending) throw new Error("Expected a pending application");
  const listing = state.listings.get(pending.listingId);
  if (!listing) throw new Error("Expected a listing");
  pending.status = "APPROVED";
  pending.updatedAt = new Date().toISOString();
  listing.status = "ON_SALE";
  listing.priceFen = pending.requestedPriceFen;
  listing.totalStock = pending.requestedTotalStock;
};

test.describe("全链路交易闭环 · 发布 → 审批 → 上架 → 买家下单 → 付款解锁", () => {
  test("作者与买家双角色完整走通", async ({ browser }) => {
    // 这条链路要跨 8 个页面、十几次接口往返，默认 30s 必然不够
    test.setTimeout(120_000);
    const state: PipelineState = {
      seq: 5000,
      paymentSettled: false,
      ossObjects: new Map(),
      posts: new Map(),
      listings: new Map(),
      applies: [],
      orders: [],
      entitlements: new Set()
    };

    const authorCtx = await browser.newContext();
    const buyerCtx = await browser.newContext();
    await seedAuthenticatedSession(authorCtx, AUTHOR, AUTHOR_TOKEN);
    await seedAuthenticatedSession(buyerCtx, BUYER, BUYER_TOKEN);
    await installPipelineRouter(authorCtx, state);
    await installPipelineRouter(buyerCtx, state);

    const authorPage = await authorCtx.newPage();
    const buyerPage = await buyerCtx.newPage();

    try {
      const postTitle = "全链路 E2E 测试知文";
      const secretBody =
        "这是只有作者和已购用户才能看到的完整知文正文，包含完整的原理拆解、压测数据与复现步骤，只在购买之后解锁。";

      // 1. 作者创作并发布知文
      await authorPage.goto("/create");
      await authorPage.getByPlaceholder("填写标题会有更多赞哦").fill(postTitle);
      await authorPage.getByPlaceholder("输入正文描述，真诚有价值的分享予人温暖").fill(secretBody);
      await authorPage.getByRole("button", { name: "发布", exact: true }).click();

      await expect(authorPage).toHaveURL(/\/post\/\d+/, { timeout: 15_000 });
      const postUrl = new URL(authorPage.url());
      const postPath = postUrl.pathname;
      await expect(authorPage.getByText(secretBody)).toBeVisible({ timeout: 10_000 });

      // 2. 作者进入 /apply，勾选作品后用一个汇总表单提交上架申请
      await authorPage.goto("/apply");
      await expect(authorPage.getByText(postTitle)).toBeVisible();
      await authorPage.getByRole("checkbox", { name: `选择《${postTitle}》` }).check();
      await authorPage.getByRole("button", { name: /发起申请/ }).click();
      await authorPage.getByLabel("售价（元）").fill("19.90");
      await authorPage.getByLabel("限售份数").fill("5");
      await authorPage.getByLabel("申请理由").fill("包含完整原理拆解与压测数据，符合收费标准。");
      await authorPage.getByLabel("审批附件").setInputFiles({
        name: "proof.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("approval attachment")
      });
      await authorPage.getByRole("button", { name: /提交 1 篇申请/ }).click();

      await expect(authorPage.getByText(/已提交 1 篇上架申请/)).toBeVisible();
      await expect(authorPage.getByText("审核中")).toBeVisible();

      // 3. 模拟审批回调通过，作者在 /applications 看到在售并测试停售/重新上架
      approvePendingApplication(state);
      await authorPage.goto("/applications");
      await expect(authorPage.getByText(postTitle)).toBeVisible();
      // 筛选项 <option> 里也有「已通过」「在售」字样，必须限定到这一行，否则 strict mode 撞车
      const applicationRow = authorPage.getByRole("row").filter({ hasText: postTitle });
      await expect(applicationRow.getByText("已通过")).toBeVisible();
      await expect(applicationRow.getByText("在售")).toBeVisible();

      await applicationRow.getByRole("button", { name: "停售" }).click();
      await expect(applicationRow.getByText("已停售")).toBeVisible();
      await applicationRow.getByRole("button", { name: /重新上架|上架/ }).click();
      await expect(applicationRow.getByText("在售")).toBeVisible();

      // 4. 买家打开帖子详情页看到付费锁定状态，点击购买生成待支付订单
      await buyerPage.goto(postPath);
      await expect(buyerPage.getByText("解锁完整知文")).toBeVisible();
      await expect(buyerPage.getByText("¥19.90")).toBeVisible();
      await expect(buyerPage.getByText(secretBody)).toHaveCount(0);

      await buyerPage.getByRole("button", { name: "购买知文" }).click();
      await expect(buyerPage.getByAltText("支付宝付款二维码")).toBeVisible();
      await expect(buyerPage.getByRole("link", { name: "打开支付宝" })).toBeVisible();

      // 5. 买家前往 /orders 查看待支付订单，支付完成后点「确认支付」解锁
      await buyerPage.goto("/orders");
      await expect(buyerPage.getByText(postTitle)).toBeVisible();
      // 状态筛选 <option> 里也有「待支付」且是隐藏的，必须限定到这一单
      const orderRow = buyerPage.getByRole("row").filter({ hasText: postTitle });
      await expect(orderRow.getByText("待支付")).toBeVisible();

      state.paymentSettled = true;
      await buyerPage.getByRole("button", { name: "确认支付" }).click();
      await expect(buyerPage.getByText(`《${postTitle}》付款已确认，可随时永久阅读`)).toBeVisible();
      await expect(buyerPage.getByRole("link", { name: "阅读知文" })).toBeVisible();

      // 6. 买家点「阅读知文」回到详情页，验证完整正文已解锁
      await buyerPage.getByRole("link", { name: "阅读知文" }).click();
      await expect(buyerPage).toHaveURL(new RegExp(`${postPath}$`));
      await expect(buyerPage.getByText("已购买，可永久阅读。")).toBeVisible();
      await expect(buyerPage.getByText(secretBody)).toBeVisible();

      // 7. 作者随后停售该商品，已购买家依然永久可读
      await authorPage.goto("/applications");
      await applicationRow.getByRole("button", { name: "停售" }).click();
      await expect(applicationRow.getByText("已停售")).toBeVisible();

      await buyerPage.reload();
      await expect(buyerPage.getByText(secretBody)).toBeVisible();
    } finally {
      // 页面里还有未结束的流式请求时，context.close() 会一直等下去，把用例拖到超时。
      // 这里给关闭动作加个上限：关不掉就直接放行，浏览器由 Playwright 在用例结束时回收。
      const closeWithTimeout = (ctx: BrowserContext) =>
        Promise.race([
          ctx.close().catch(() => undefined),
          new Promise<void>(resolve => setTimeout(resolve, 5_000))
        ]);
      await closeWithTimeout(authorCtx);
      await closeWithTimeout(buyerCtx);
    }
  });
});
