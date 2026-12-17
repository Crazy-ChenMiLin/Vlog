import { knowpostService, uploadToPresigned } from "@/services/knowpostService";
import { useEffect, useId, useRef, useState } from "react";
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

export type SaleFieldName = "price" | "stock" | "reason" | "attachment";
export type SaleFieldErrors = Partial<Record<SaleFieldName, string>>;

const SALE_FIELD_ORDER: SaleFieldName[] = ["price", "stock", "reason", "attachment"];

export const emptySaleFields: SaleFields = { price: "", stock: "", reason: "", attachment: null };

const money = (fen: number) => (fen / 100).toFixed(2);

function parsedRequestedPriceFen(amount: string): number {
  const [yuan, cents = ""] = amount.split(".");
  return Number(yuan) * 100 + Number(cents.padEnd(2, "0"));
}

export function getSaleFieldErrors(
  values: SaleFields,
  rules: ApplicationRules,
  previousAttachment?: string | null
): SaleFieldErrors {
  const errors: SaleFieldErrors = {};
  const amount = values.price.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
    errors.price = "请输入售价，最多保留两位小数";
  } else {
    const requestedPriceFen = parsedRequestedPriceFen(amount);
    if (!Number.isSafeInteger(requestedPriceFen) || requestedPriceFen < rules.minPriceFen
        || requestedPriceFen > rules.maxPriceFen) {
      errors.price = `售价须在 ¥${money(rules.minPriceFen)} 至 ¥${money(rules.maxPriceFen)} 之间`;
    }
  }

  const limit = values.stock.trim();
  if (limit) {
    const requestedTotalStock = Number(limit);
    if (!/^\d+$/.test(limit) || !Number.isInteger(requestedTotalStock)
        || requestedTotalStock < 1 || requestedTotalStock > 2147483647) {
      errors.stock = "限售份数须为正整数";
    }
  }

  const applyReason = values.reason.trim();
  if (applyReason.length < 5 || applyReason.length > 500) {
    errors.reason = "申请理由须为 5 至 500 字";
  }

  if ((!values.attachment && !previousAttachment) || values.attachment?.size === 0) {
    errors.attachment = "请上传审批附件";
  }
  return errors;
}

export function validateSaleFields(values: SaleFields, rules: ApplicationRules, previousAttachment?: string | null) {
  const errors = getSaleFieldErrors(values, rules, previousAttachment);
  const firstInvalid = SALE_FIELD_ORDER.find(field => errors[field]);
  if (firstInvalid) throw new Error(errors[firstInvalid]);
  const limit = values.stock.trim();
  return {
    requestedPriceFen: parsedRequestedPriceFen(values.price.trim()),
    requestedTotalStock: limit ? Number(limit) : null,
    applyReason: values.reason.trim()
  };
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
  errors?: SaleFieldErrors;
};

export default function SaleApplicationFields({
  values,
  onChange,
  rules,
  previousAttachment,
  errors
}: Props) {
  const idPrefix = useId();
  const fileLabelId = `${idPrefix}-attachment-label`;
  const [fileItems, setFileItems] = useState<UploadFileItem[]>([]);
  const priceRef = useRef<HTMLInputElement>(null);
  const stockRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const previousErrorsRef = useRef<SaleFieldErrors | undefined>(undefined);

  useEffect(() => {
    if (!values.attachment && fileItems.length > 0) {
      setFileItems([]);
    }
  }, [values.attachment, fileItems.length]);

  // 只在本次提交新冒出的错误上移动焦点，避免用户修正一项时焦点被其他残留错误抢走
  useEffect(() => {
    const previous = previousErrorsRef.current;
    previousErrorsRef.current = errors;
    if (!errors) return;
    const firstNew = SALE_FIELD_ORDER.find(field => errors[field] && !previous?.[field]);
    if (!firstNew) return;
    if (firstNew === "price") priceRef.current?.focus();
    else if (firstNew === "stock") stockRef.current?.focus();
    else if (firstNew === "reason") reasonRef.current?.focus();
  }, [errors]);

  const priceError = errors?.price;
  const stockError = errors?.stock;
  const reasonError = errors?.reason;
  const attachmentError = errors?.attachment;
  const keepPreviousAttachment = Boolean(previousAttachment) && fileItems.length === 0;

  return (
    <div className={styles.fields}>
      <div className={styles.row}>
        <label className={styles.label} htmlFor={`${idPrefix}-price`}>
          售价（元）<span className={styles.required} aria-hidden="true">*</span>
        </label>
        <div className={styles.control}>
          <input
            ref={priceRef}
            id={`${idPrefix}-price`}
            className={styles.input}
            inputMode="decimal"
            placeholder="请输入"
            value={values.price}
            required
            aria-invalid={Boolean(priceError)}
            aria-describedby={
              priceError
                ? `${idPrefix}-price-error`
                : rules
                  ? `${idPrefix}-price-hint`
                  : undefined
            }
            onChange={event => onChange({ ...values, price: event.target.value })}
          />
          {priceError ? (
            <p id={`${idPrefix}-price-error`} className={styles.errorText} role="alert">
              {priceError}
            </p>
          ) : rules ? (
            <p id={`${idPrefix}-price-hint`} className={styles.hint}>
              ¥{money(rules.minPriceFen)}–¥{money(rules.maxPriceFen)}
            </p>
          ) : null}
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label} htmlFor={`${idPrefix}-stock`}>
          限售份数
        </label>
        <div className={styles.control}>
          <input
            ref={stockRef}
            id={`${idPrefix}-stock`}
            className={styles.input}
            inputMode="numeric"
            value={values.stock}
            placeholder="不填则不限量"
            aria-invalid={Boolean(stockError)}
            aria-describedby={stockError ? `${idPrefix}-stock-error` : undefined}
            onChange={event => onChange({ ...values, stock: event.target.value })}
          />
          {stockError ? (
            <p id={`${idPrefix}-stock-error`} className={styles.errorText} role="alert">
              {stockError}
            </p>
          ) : null}
        </div>
      </div>

      <div className={styles.row}>
        <label className={styles.label} htmlFor={`${idPrefix}-reason`}>
          申请理由<span className={styles.required} aria-hidden="true">*</span>
        </label>
        <div className={styles.control}>
          <textarea
            ref={reasonRef}
            id={`${idPrefix}-reason`}
            className={styles.textarea}
            value={values.reason}
            rows={3}
            maxLength={500}
            required
            placeholder="请输入"
            aria-invalid={Boolean(reasonError)}
            aria-describedby={reasonError ? `${idPrefix}-reason-error` : `${idPrefix}-reason-hint`}
            onChange={event => onChange({ ...values, reason: event.target.value })}
          />
          {reasonError ? (
            <p id={`${idPrefix}-reason-error`} className={styles.errorText} role="alert">
              {reasonError}
            </p>
          ) : (
            <p id={`${idPrefix}-reason-hint`} className={styles.hint}>
              5 至 500 字
            </p>
          )}
        </div>
      </div>

      <div className={styles.row}>
        <span id={fileLabelId} className={styles.label}>
          审批附件{!previousAttachment ? <span className={styles.required} aria-hidden="true">*</span> : null}
        </span>
        <div className={styles.control}>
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
            className={styles.upload}
          >
            <button type="button" className={styles.uploadLine}>
              <span className={styles.uploadAction}>
                {keepPreviousAttachment ? "更换附件" : "选择文件"}
              </span>
              <span className={styles.uploadHint}>
                {keepPreviousAttachment ? "保留原附件" : "图片 / PDF / Office / TXT"}
              </span>
            </button>
          </DocumentFileUpload>
          {attachmentError ? (
            <p className={styles.errorText} role="alert">
              {attachmentError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
