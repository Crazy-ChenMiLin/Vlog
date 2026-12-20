import assert from "node:assert/strict";
import test from "node:test";
import { designDocsForPaths, loadProductDesignContext } from "./product-design.mjs";

test("反馈页前端改动会注入表单设计规范", () => {
  const docs = designDocsForPaths(["zhiguang_fe/src/pages/FeedbackPage.tsx"]);
  assert.ok(docs.includes("表单设计skills.md"));
  const context = loadProductDesignContext(["zhiguang_fe/src/pages/FeedbackPage.tsx"]);
  assert.match(context, /表单设计skills\.md/);
  assert.match(context, /必填/);
  assert.match(context, /同一信息只讲一次/);
});

test("上传组件改动会注入上传组件设计规范", () => {
  const docs = designDocsForPaths(["zhiguang_fe/src/components/common/DocumentFileUpload.tsx"]);
  assert.ok(docs.includes("上传组件设计规范.md"));
  const context = loadProductDesignContext(["zhiguang_fe/src/components/common/DocumentFileUpload.tsx"]);
  assert.match(context, /上传组件设计规范\.md/);
});

test("非前端改动不注入规范，未归类前端文件回退全部规范", () => {
  assert.deepEqual(designDocsForPaths(["zhiguang_be/src/main/java/Foo.java"]), []);
  assert.equal(loadProductDesignContext(["README.md"]), "");

  const fallback = designDocsForPaths(["zhiguang_fe/src/utils/misc.ts"]);
  assert.ok(fallback.includes("表单设计skills.md"));
  assert.ok(fallback.includes("上传组件设计规范.md"));
  assert.ok(fallback.includes("导航栏设计.md"));
});
