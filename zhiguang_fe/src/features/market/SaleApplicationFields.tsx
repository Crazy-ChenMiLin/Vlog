import { knowpostService, uploadToPresigned } from "@/services/knowpostService";
import { useEffect, useId, useState } from "react";
import DocumentFileUpload from "@/components/common/DocumentFileUpload";
import type { UploadFileItem } from "@/components/common/DocumentFileUpload";
import type { ApplicationRules, ApplyForSale } from "@/types/market";
import styles from "./SaleApplicationFields.module.css";

const SALE_ATTACHMENT_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx,.txt";

export type SaleFields = {
  price: string;
  stock: string;
  reason: string;
  attachment: File | null;
};

export const emptySaleFields: SaleFields = { price: "", stock: "", reason: "", attachment: null };

const money = (fen: number) => (fen / 100).toFixed(2);

export function validateSaleFields(values: SaleFields, rules: ApplicationRules, previousAttachment?: string | null) {
  const amount = values.price.trim();
  const limit = values.stock.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
    throw new Error("请输入售价，最多保留两位小数");
  }
  const [yuan, cents = ""] = amount.split(".");
  const requestedPriceFen = Number(yuan) * 100 + Number(cents.padEnd(2, "0"));
  if (!Number.isSafeInteger(requestedPriceFen) || requestedPriceFen < rules.minPriceFen
      || requestedPriceFen > rules.maxPriceFen) {
    throw new Error(`售价须在 ¥${money(rules.minPriceFen)} 至 ¥${money(rules.maxPriceFen)} 之间`);
  }
  const requestedTotalStock = limit ? Number(limit) : null;
  if (requestedTotalStock !== null && (!/^\d+$/.test(limit) || !Number.isInteger(requestedTotalStock)
      || requestedTotalStock < 1 || requestedTotalStock > 2147483647)) {
    throw new Error("限售份数须为正整数");
  }
  const applyReason = values.reason.trim();
  if (applyReason.length < 5 || applyReason.length > 500) throw new Error("申请理由须为 5 至 500 字");
  if ((!values.attachment && !previousAttachment) || values.attachment?.size === 0) {
    throw new Error("请上传审批附件");
  }
  return { requestedPriceFen, requestedTotalStock, applyReason };
}

export async function prepareSaleApplication(
  postId: string,
  fields: ReturnType<typeof validateSaleFields>,
  file: File | null,
  previousAttachment?: string | null
): Promise<ApplyForSale> {
  let attachmentUrl = previousAttachment;
  if (file) {
    const ext = file.name.match(/\.[a-z0-9]{1,12}$/i)?.[0] ?? ".bin";
    const presign = await knowpostService.presign({
      scene: "knowpost_sale_attachment", postId, contentType: "application/octet-stream", ext
    });
    if (!presign.publicUrl) throw new Error("审批附件地址暂不可用");
    await uploadToPresigned(presign.putUrl, presign.headers, file);
    attachmentUrl = presign.publicUrl;
  }
  if (!attachmentUrl) throw new Error("请上传审批附件");
  return { ...fields, attachmentUrl };
}

type Props = {
  values: SaleFields;
  onChange: (value: SaleFields) => void;
  rules?: ApplicationRules;
  previousAttachment?: string | null;
};

export default function SaleApplicationFields({ values, onChange, rules, previousAttachment }: Props) {
  const fileLabelId = useId();
  const [fileItems, setFileItems] = useState<UploadFileItem[]>([]);

  useEffect(() => {
    if (!values.attachment && fileItems.length > 0) {
      setFileItems([]);
    }
  }, [values.attachment, fileItems.length]);

  return (
    <div className={styles.fields}>
      <div className={styles.numbers}>
        <label>
          售价（元）
          <input inputMode="decimal" placeholder="0.00" value={values.price} required
            onChange={event => onChange({ ...values, price: event.target.value })} />
          {rules && <small>¥{money(rules.minPriceFen)}–¥{money(rules.maxPriceFen)}</small>}
        </label>
        <label>
          限售份数
          <input inputMode="numeric" value={values.stock} placeholder="不限量"
            onChange={event => onChange({ ...values, stock: event.target.value })} />
        </label>
      </div>
      <label>
        申请理由
        <textarea value={values.reason} rows={3} maxLength={500} required placeholder="说明为什么申请收费"
          onChange={event => onChange({ ...values, reason: event.target.value })} />
        <small>5 至 500 字</small>
      </label>
      <div className={styles.attachmentField}>
        <span id={fileLabelId} className={styles.attachmentLabel}>审批附件</span>
        <DocumentFileUpload
          value={fileItems}
          onChange={items => {
            setFileItems(items);
            onChange({ ...values, attachment: items[0]?.file ?? null });
          }}
          autoUpload={false}
          accept={SALE_ATTACHMENT_ACCEPT}
          limit={1}
          required={!previousAttachment}
          ariaLabelledBy={fileLabelId}
          placeholder={previousAttachment ? "已保留上一份附件，点击更换" : "点击或拖拽选择审批附件"}
          hint="支持图片、PDF、Office 文档、TXT"
        />
        <small>{previousAttachment ? "可保留上一份附件，或重新上传" : "附件链接将发送给飞书审批人"}</small>
      </div>
    </div>
  );
}
