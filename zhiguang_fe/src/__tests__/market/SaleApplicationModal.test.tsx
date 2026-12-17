import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import SaleApplicationModal from "@/features/market/SaleApplicationModal";
import { emptySaleFields } from "@/features/market/SaleApplicationFields";
import type { SaleFields } from "@/features/market/SaleApplicationFields";
import type { ApplicationRules, MyWork } from "@/types/market";

const rules: ApplicationRules = { available: true, minPriceFen: 100, maxPriceFen: 1000000 };

const works: MyWork[] = [
  {
    postId: "p1",
    title: "付费帖子",
    visible: "public",
    publishTime: "2026-12-17T12:31:00",
    listingStatus: null,
    listingStatusLabel: null,
    priceFen: null,
    approvalStatus: null,
    approvalStatusLabel: null,
    rejectReason: null,
    requestedPriceFen: null,
    canApply: true,
    soldCount: 0,
    revenueFen: 0
  }
];

const noop = vi.fn();

function Harness({
  onSubmit,
  previousAttachment
}: {
  onSubmit: () => void;
  previousAttachment?: string | null;
}) {
  const [values, setValues] = useState<SaleFields>(emptySaleFields);
  return (
    <SaleApplicationModal
      open
      works={works}
      values={values}
      onChange={setValues}
      rules={rules}
      previousAttachment={previousAttachment}
      error={null}
      submitting={false}
      progress={{ done: 0, total: 1, title: "" }}
      onSubmit={onSubmit}
      onClose={noop}
    />
  );
}

describe("SaleApplicationModal", () => {
  it("打开时售价不预填 0.00，也不显示任何说明小字", () => {
    render(<Harness onSubmit={vi.fn()} />);
    const price = screen.getByLabelText(/售价/);
    expect(price).toHaveValue("");
    expect(price).toHaveAttribute("placeholder", "请输入");
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(screen.queryByText(/飞书/)).not.toBeInTheDocument();
    expect(screen.queryByText(/会应用到全部选中作品/)).not.toBeInTheDocument();
  });

  it("空表单提交时在字段旁提示错误，修改对应字段后只清除该项错误", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    await user.click(screen.getByRole("button", { name: /提交 1 篇申请/ }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("请输入售价，最多保留两位小数")).toBeInTheDocument();
    expect(screen.getByText("申请理由须为 5 至 500 字")).toBeInTheDocument();
    expect(screen.getByText("请上传审批附件")).toBeInTheDocument();

    const price = screen.getByLabelText(/售价/);
    expect(price).toHaveAttribute("aria-invalid", "true");
    expect(price).toHaveAccessibleDescription("请输入售价，最多保留两位小数");
    expect(price).toHaveFocus();

    await user.type(price, "12.5");

    expect(screen.queryByText("请输入售价，最多保留两位小数")).not.toBeInTheDocument();
    expect(price).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByText("申请理由须为 5 至 500 字")).toBeInTheDocument();
  });

  it("已有审批附件时无需重新上传", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <Harness onSubmit={onSubmit} previousAttachment="https://files.example/proof.pdf" />
    );

    await user.type(screen.getByLabelText(/售价/), "12.5");
    await user.type(screen.getByLabelText(/申请理由/), "包含完整章节与案例，值得收费");
    await user.click(screen.getByRole("button", { name: /提交 1 篇申请/ }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("字段合法时可提交", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { container } = render(<Harness onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText(/售价/), "12.5");
    await user.type(screen.getByLabelText(/申请理由/), "包含完整章节与案例，值得收费");
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    await user.upload(fileInput as HTMLInputElement, new File(["proof"], "proof.pdf", { type: "application/pdf" }));
    await waitFor(() => {
      expect(screen.queryByText("请上传审批附件")).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /提交 1 篇申请/ }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
