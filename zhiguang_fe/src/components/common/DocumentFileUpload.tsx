import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import styles from "./DocumentFileUpload.module.css";

export type UploadFileStatus = "local" | "ready" | "uploading" | "done" | "error";

export type UploadFileItem = {
  uid: string;
  name: string;
  size?: number;
  type?: string;
  url?: string;
  file?: File;
  status: UploadFileStatus;
  progress?: number;
  errorMessage?: string;
};

export type UploadRequestHelpers = {
  onProgress: (percent: number) => void;
};

export type UploadRequestResult = {
  url?: string;
  name?: string;
};

export type DocumentFileUploadHandle = {
  openFilePicker: () => void;
  uploadPending: () => Promise<UploadFileItem[]>;
  clear: () => void;
};

export type DocumentFileUploadProps = {
  value?: UploadFileItem[];
  defaultValue?: UploadFileItem[];
  onChange?: (items: UploadFileItem[]) => void;
  uploadRequest?: (
    file: File,
    helpers: UploadRequestHelpers
  ) => Promise<UploadRequestResult | string | void>;
  autoUpload?: boolean;
  /** 页面级传入格式白名单，默认不限制（undefined = 全放开） */
  accept?: string;
  limit?: number;
  multiple?: boolean;
  maxSize?: number;
  /** 全局默认开启快捷粘贴，详情只读态自动跳过 */
  enablePaste?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  required?: boolean;
  preventDuplicate?: boolean;
  onDuplicate?: (file: File, existing: UploadFileItem) => Promise<boolean> | boolean;
  replaceOnSingle?: boolean;
  showFileList?: boolean;
  showOverlay?: boolean;
  onPreview?: (item: UploadFileItem) => void;
  onRemove?: (item: UploadFileItem) => void | Promise<void>;
  onError?: (message: string) => void;
  inputId?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  placeholder?: string;
  hint?: string;
  className?: string;
  children?: ReactNode;
};

type PasteTarget = {
  id: string;
  getRootEl: () => HTMLElement | null;
  isEnabled: () => boolean;
  handleFiles: (files: File[], source: "paste") => void;
  notifyPrompt: (msg: string) => void;
};

const pasteTargets = new Map<string, PasteTarget>();
let lastInteractedTargetId: string | null = null;
let globalPasteListenerAttached = false;

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName === "INPUT") {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return !["file", "checkbox", "radio", "button", "submit", "reset", "range", "color"].includes(type);
  }
  return false;
}

function isElementVisible(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return el.getClientRects().length > 0;
}

function formatTimestampWithMs(date: Date): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const yyyy = date.getFullYear();
  const MM = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const HH = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  const SSS = pad(date.getMilliseconds(), 3);
  return `${yyyy}${MM}${dd}-${HH}${mm}${ss}${SSS}`;
}

function normalizePastedFile(file: File): File {
  const isAnonymous = !file.name || /^image\.(png|jpe?g|webp|bmp)$/i.test(file.name);
  if (!isAnonymous) return file;
  const extFromType = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const ext = file.name.match(/\.[^.]+$/)?.[0] || `.${extFromType}`;
  const synthesizedName = `截图-${formatTimestampWithMs(new Date())}${ext}`;
  return new File([file], synthesizedName, { type: file.type || "image/png", lastModified: Date.now() });
}

function extractClipboardFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const files: File[] = [];
  if (clipboardData.files && clipboardData.files.length > 0) {
    for (const file of Array.from(clipboardData.files)) {
      files.push(file);
    }
    return files;
  }
  if (clipboardData.items) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  return files;
}

function handleGlobalPaste(event: ClipboardEvent) {
  const rawFiles = extractClipboardFiles(event.clipboardData);
  if (rawFiles.length === 0) return;

  // 文本优先：焦点在文本输入框且剪贴板包含纯文本时，不拦截文本粘贴
  const plainText = event.clipboardData?.getData("text/plain") ?? "";
  if (isEditableElement(document.activeElement) && plainText.trim().length > 0) {
    return;
  }

  const visibleEnabledTargets = Array.from(pasteTargets.values()).filter(
    target => target.isEnabled() && isElementVisible(target.getRootEl())
  );
  if (visibleEnabledTargets.length === 0) return;

  // 路由优先级：焦点所在区 > 最近点击/hover 过的区 > 唯一可见区
  const activeEl = document.activeElement;
  let chosen = visibleEnabledTargets.find(t => activeEl && t.getRootEl()?.contains(activeEl));
  if (!chosen && lastInteractedTargetId) {
    chosen = visibleEnabledTargets.find(t => t.id === lastInteractedTargetId);
  }
  if (!chosen && visibleEnabledTargets.length === 1) {
    chosen = visibleEnabledTargets[0];
  }

  event.preventDefault();
  if (!chosen) {
    visibleEnabledTargets[0]?.notifyPrompt("请先点击要粘贴的上传区域");
    return;
  }

  const normalizedFiles = rawFiles.map(normalizePastedFile);
  chosen.handleFiles(normalizedFiles, "paste");
}

function ensureGlobalPasteListener() {
  if (typeof document === "undefined") return;
  if (pasteTargets.size > 0 && !globalPasteListenerAttached) {
    document.addEventListener("paste", handleGlobalPaste);
    globalPasteListenerAttached = true;
  } else if (pasteTargets.size === 0 && globalPasteListenerAttached) {
    document.removeEventListener("paste", handleGlobalPaste);
    globalPasteListenerAttached = false;
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isFileAccepted(file: File, accept?: string): boolean {
  if (!accept || !accept.trim()) return true;
  const tokens = accept
    .split(",")
    .map(t => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const fileName = file.name.toLowerCase();
  const mimeType = (file.type || "").toLowerCase();

  return tokens.some(token => {
    if (token.startsWith(".")) {
      return fileName.endsWith(token);
    }
    if (token.endsWith("/*")) {
      const prefix = token.slice(0, -1);
      return mimeType.startsWith(prefix);
    }
    return mimeType === token;
  });
}

function createUid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function safeCreateObjectUrl(file: File): string | undefined {
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return URL.createObjectURL(file);
  }
  return undefined;
}

function safeRevokeObjectUrl(url?: string) {
  if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
}

const DocumentFileUpload = forwardRef<DocumentFileUploadHandle, DocumentFileUploadProps>(
  function DocumentFileUpload(
    {
      value,
      defaultValue = [],
      onChange,
      uploadRequest,
      autoUpload = true,
      accept,
      limit,
      multiple = false,
      maxSize,
      enablePaste = true,
      readOnly = false,
      disabled = false,
      required = false,
      preventDuplicate = true,
      onDuplicate,
      replaceOnSingle = true,
      showFileList = true,
      showOverlay = true,
      onPreview,
      onRemove,
      onError,
      inputId,
      ariaLabel,
      ariaLabelledBy,
      placeholder = "点击或拖拽文件到此处上传",
      hint,
      className,
      children
    },
    ref
  ) {
    const reactId = useId();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const createdBlobUrlsRef = useRef<Set<string>>(new Set());

    const [internalItems, setInternalItems] = useState<UploadFileItem[]>(defaultValue);
    const items = value ?? internalItems;
    const itemsRef = useRef<UploadFileItem[]>(items);
    itemsRef.current = items;

    const [dragActive, setDragActive] = useState(false);
    const [localError, setLocalError] = useState<string | null>(null);
    const [activeUploadCount, setActiveUploadCount] = useState(0);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [uploadingFileName, setUploadingFileName] = useState<string>("");

    const isControlled = value !== undefined;
    const allowMultiple = multiple || (typeof limit === "number" && limit > 1);
    const isSingleReplace = limit === 1 && !allowMultiple && replaceOnSingle;
    const effectiveDisabled = disabled || readOnly;

    const updateItems = useCallback(
      (updater: UploadFileItem[] | ((prev: UploadFileItem[]) => UploadFileItem[])) => {
        const next = typeof updater === "function" ? updater(itemsRef.current) : updater;
        itemsRef.current = next;
        if (!isControlled) {
          setInternalItems(next);
        }
        onChange?.(next);
      },
      [isControlled, onChange]
    );

    const reportError = useCallback(
      (msg: string) => {
        setLocalError(msg);
        onError?.(msg);
      },
      [onError]
    );

    const markUploadStart = useCallback((fileName: string) => {
      setActiveUploadCount(c => c + 1);
      setUploadingFileName(fileName);
      setUploadProgress(0);
    }, []);

    const markUploadEnd = useCallback(() => {
      setActiveUploadCount(c => {
        const next = Math.max(0, c - 1);
        if (next === 0) {
          setUploadProgress(0);
          setUploadingFileName("");
        }
        return next;
      });
    }, []);

    useEffect(() => {
      const blobUrls = createdBlobUrlsRef.current;
      return () => {
        blobUrls.forEach(url => safeRevokeObjectUrl(url));
        blobUrls.clear();
      };
    }, []);

    const resetNativeInput = useCallback(() => {
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }, []);

    const checkLocalFile = useCallback(
      async (file: File, currentList: UploadFileItem[]): Promise<"ok" | "replace" | "skip"> => {
        if (file.size === 0) {
          reportError(`「${file.name}」为空文件，请重新选择`);
          return "skip";
        }
        if (!isFileAccepted(file, accept)) {
          reportError(`「${file.name}」格式不支持，请检查允许的文件类型`);
          return "skip";
        }
        if (typeof maxSize === "number" && file.size > maxSize) {
          reportError(`「${file.name}」超过大小限制（最大 ${formatFileSize(maxSize)}）`);
          return "skip";
        }

        const existingDup = currentList.find(item => item.name === file.name);
        if (existingDup && preventDuplicate) {
          if (onDuplicate) {
            const allowReplace = await onDuplicate(file, existingDup);
            if (!allowReplace) {
              reportError(`「${file.name}」已上传`);
              return "skip";
            }
            return "replace";
          }
          reportError(`「${file.name}」已上传`);
          return "skip";
        }

        if (typeof limit === "number" && currentList.length >= limit) {
          if (isSingleReplace) {
            return "replace";
          }
          reportError(`最多只可上传 ${limit} 个文件`);
          return "skip";
        }

        return "ok";
      },
      [accept, isSingleReplace, limit, maxSize, onDuplicate, preventDuplicate, reportError]
    );

    const runUploadForItem = useCallback(
      async (targetItem: UploadFileItem): Promise<UploadFileItem | null> => {
        if (!uploadRequest || !targetItem.file) {
          return targetItem;
        }
        markUploadStart(targetItem.name);
        updateItems(prev =>
          prev.map(it =>
            it.uid === targetItem.uid ? { ...it, status: "uploading", progress: 0 } : it
          )
        );

        try {
          const res = await uploadRequest(targetItem.file, {
            onProgress: percent => {
              const clamped = Math.max(0, Math.min(100, Math.round(percent)));
              setUploadProgress(clamped);
              updateItems(prev =>
                prev.map(it => (it.uid === targetItem.uid ? { ...it, progress: clamped } : it))
              );
            }
          });

          const resolvedUrl =
            typeof res === "string"
              ? res
              : res && typeof res === "object" && res.url
                ? res.url
                : targetItem.url;
          const resolvedName =
            res && typeof res === "object" && res.name ? res.name : targetItem.name;

          const doneItem: UploadFileItem = {
            ...targetItem,
            name: resolvedName,
            url: resolvedUrl,
            status: "done",
            progress: 100
          };

          updateItems(prev => prev.map(it => (it.uid === targetItem.uid ? doneItem : it)));
          return doneItem;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "上传失败，请重试";
          reportError(`「${targetItem.name}」上传失败：${msg}`);
          // 失败自清理：移除失败条目，避免本地残留导致状态卡死
          if (targetItem.url && createdBlobUrlsRef.current.has(targetItem.url)) {
            safeRevokeObjectUrl(targetItem.url);
            createdBlobUrlsRef.current.delete(targetItem.url);
          }
          updateItems(prev => prev.filter(it => it.uid !== targetItem.uid));
          return null;
        } finally {
          markUploadEnd();
        }
      },
      [markUploadEnd, markUploadStart, reportError, updateItems, uploadRequest]
    );

    const processFiles = useCallback(
      async (incomingFiles: File[]) => {
        if (effectiveDisabled || incomingFiles.length === 0) return;
        setLocalError(null);

        const filesToProcess = allowMultiple ? incomingFiles : [incomingFiles[0]];
        const staged: Array<{ item: UploadFileItem; replaceExisting: boolean }> = [];
        let simulatedList = [...itemsRef.current];

        for (const file of filesToProcess) {
          const decision = await checkLocalFile(file, simulatedList);
          if (decision === "skip") continue;

          const blobUrl = safeCreateObjectUrl(file);
          if (blobUrl) {
            createdBlobUrlsRef.current.add(blobUrl);
          }

          const item: UploadFileItem = {
            uid: createUid(),
            name: file.name,
            size: file.size,
            type: file.type,
            url: blobUrl,
            file,
            status: autoUpload && uploadRequest ? "ready" : "local",
            progress: 0
          };

          if (decision === "replace") {
            if (isSingleReplace) {
              simulatedList = [item];
            } else {
              simulatedList = simulatedList.map(it => (it.name === file.name ? item : it));
            }
            staged.push({ item, replaceExisting: true });
          } else {
            simulatedList = [...simulatedList, item];
            staged.push({ item, replaceExisting: false });
          }
        }

        if (staged.length === 0) {
          resetNativeInput();
          return;
        }

        updateItems(prev => {
          let next = [...prev];
          for (const entry of staged) {
            if (entry.replaceExisting) {
              if (isSingleReplace) {
                next.forEach(old => {
                  if (old.url && createdBlobUrlsRef.current.has(old.url)) {
                    safeRevokeObjectUrl(old.url);
                    createdBlobUrlsRef.current.delete(old.url);
                  }
                });
                next = [entry.item];
              } else {
                next = next.map(old => (old.name === entry.item.name ? entry.item : old));
              }
            } else {
              next.push(entry.item);
            }
          }
          return next;
        });

        resetNativeInput();

        if (autoUpload && uploadRequest) {
          for (const entry of staged) {
            await runUploadForItem(entry.item);
          }
        }
      },
      [
        allowMultiple,
        autoUpload,
        checkLocalFile,
        effectiveDisabled,
        isSingleReplace,
        resetNativeInput,
        runUploadForItem,
        updateItems,
        uploadRequest
      ]
    );

    const processFilesRef = useRef(processFiles);
    processFilesRef.current = processFiles;

    useEffect(() => {
      if (!enablePaste || effectiveDisabled) return;

      const target: PasteTarget = {
        id: reactId,
        getRootEl: () => rootRef.current,
        isEnabled: () => enablePaste && !effectiveDisabled,
        handleFiles: files => {
          void processFilesRef.current(files);
        },
        notifyPrompt: msg => {
          reportError(msg);
        }
      };

      pasteTargets.set(reactId, target);
      ensureGlobalPasteListener();

      return () => {
        pasteTargets.delete(reactId);
        if (lastInteractedTargetId === reactId) {
          lastInteractedTargetId = null;
        }
        ensureGlobalPasteListener();
      };
    }, [effectiveDisabled, enablePaste, reactId, reportError]);

    const handleRemove = useCallback(
      async (item: UploadFileItem) => {
        if (effectiveDisabled) return;
        setLocalError(null);
        if (onRemove) {
          await onRemove(item);
        }
        if (item.url && createdBlobUrlsRef.current.has(item.url)) {
          safeRevokeObjectUrl(item.url);
          createdBlobUrlsRef.current.delete(item.url);
        }
        updateItems(prev => prev.filter(it => it.uid !== item.uid));
        resetNativeInput();
      },
      [effectiveDisabled, onRemove, resetNativeInput, updateItems]
    );

    const handlePreview = useCallback(
      (item: UploadFileItem) => {
        if (onPreview) {
          onPreview(item);
          return;
        }
        if (item.url) {
          window.open(item.url, "_blank", "noopener,noreferrer");
        }
      },
      [onPreview]
    );

    const uploadPending = useCallback(async (): Promise<UploadFileItem[]> => {
      const pending = itemsRef.current.filter(
        it => (it.status === "local" || it.status === "ready") && it.file
      );
      for (const item of pending) {
        await runUploadForItem(item);
      }
      return itemsRef.current;
    }, [runUploadForItem]);

    const clear = useCallback(() => {
      itemsRef.current.forEach(item => {
        if (item.url && createdBlobUrlsRef.current.has(item.url)) {
          safeRevokeObjectUrl(item.url);
          createdBlobUrlsRef.current.delete(item.url);
        }
      });
      updateItems([]);
      resetNativeInput();
      setLocalError(null);
    }, [resetNativeInput, updateItems]);

    const openFilePicker = useCallback(() => {
      if (effectiveDisabled) return;
      lastInteractedTargetId = reactId;
      inputRef.current?.click();
    }, [effectiveDisabled, reactId]);

    useImperativeHandle(
      ref,
      () => ({
        openFilePicker,
        uploadPending,
        clear
      }),
      [clear, openFilePicker, uploadPending]
    );

    // 即时模式下：ready / uploading / local 都算上传中，唯一关闭出口是 markUploadEnd()
    const isUploadingInImmediate = useMemo(() => {
      if (!autoUpload || !uploadRequest) return false;
      if (activeUploadCount > 0) return true;
      return items.some(
        it => it.status === "local" || it.status === "uploading" || it.status === "ready"
      );
    }, [activeUploadCount, autoUpload, items, uploadRequest]);

    const shouldShowOverlay = showOverlay && autoUpload && isUploadingInImmediate;

    const markInteracted = () => {
      lastInteractedTargetId = reactId;
    };

    return (
      <div
        ref={rootRef}
        className={clsx(styles.wrapper, className)}
        onPointerDown={markInteracted}
        onMouseEnter={markInteracted}
        onFocus={markInteracted}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          className={styles.hiddenInput}
          accept={accept}
          multiple={allowMultiple}
          required={required}
          disabled={effectiveDisabled}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          onChange={e => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            void processFiles(list);
          }}
        />

        {!readOnly &&
          (children ? (
            <div
              className={clsx(styles.customTrigger, effectiveDisabled && styles.disabled)}
              onClick={openFilePicker}
              onKeyDown={e => {
                if (e.key !== "Enter" && e.key !== " ") return;
                const target = e.target as HTMLElement;
                // 子元素是原生按钮/链接时交给它们自己的键盘行为；自定义 div 由这里兜底
                if (target.closest("button, a, input, select, textarea")) return;
                e.preventDefault();
                openFilePicker();
              }}
              onDragOver={e => {
                e.preventDefault();
                if (!effectiveDisabled) setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={e => {
                e.preventDefault();
                setDragActive(false);
                if (effectiveDisabled) return;
                const dropped = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
                void processFiles(dropped);
              }}
            >
              {children}
            </div>
          ) : (
            <div
              role="button"
              tabIndex={effectiveDisabled ? -1 : 0}
              aria-disabled={effectiveDisabled}
              className={clsx(
                styles.dropzone,
                dragActive && styles.dropzoneActive,
                effectiveDisabled && styles.disabled
              )}
              onClick={openFilePicker}
              onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openFilePicker();
                }
              }}
              onDragOver={e => {
                e.preventDefault();
                if (!effectiveDisabled) setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={e => {
                e.preventDefault();
                setDragActive(false);
                if (effectiveDisabled) return;
                const dropped = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
                void processFiles(dropped);
              }}
            >
              <span className={styles.primaryText}>{placeholder}</span>
              {enablePaste ? (
                <span className={styles.pasteHint}>
                  {hint ? `${hint} · 支持拖拽或 Ctrl+V 粘贴` : "支持拖拽或 Ctrl+V 粘贴"}
                </span>
              ) : hint ? (
                <span className={styles.pasteHint}>{hint}</span>
              ) : null}
            </div>
          ))}

        {localError ? (
          <p className={styles.errorText} role="alert">
            {localError}
          </p>
        ) : null}

        {showFileList && items.length > 0 ? (
          <ul className={styles.fileList}>
            {items.map(item => (
              <li key={item.uid} className={styles.fileItem}>
                <button
                  type="button"
                  className={styles.fileNameBtn}
                  onClick={() => handlePreview(item)}
                  title={`预览「${item.name}」`}
                >
                  {item.name}
                </button>
                <span className={styles.fileMeta}>
                  {item.status === "uploading"
                    ? `${item.progress ?? 0}%`
                    : typeof item.size === "number"
                      ? formatFileSize(item.size)
                      : ""}
                </span>
                {!readOnly ? (
                  <button
                    type="button"
                    className={styles.removeBtn}
                    onClick={() => void handleRemove(item)}
                    disabled={disabled}
                    aria-label={`移除「${item.name}」`}
                    title="移除"
                  >
                    ✕
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {shouldShowOverlay && typeof document !== "undefined"
          ? createPortal(
              <div className={styles.overlay} role="status" aria-live="polite">
                <div className={styles.overlayCard}>
                  <div className={styles.spinner} />
                  <div className={styles.overlayPercent}>{uploadProgress}%</div>
                  <div className={styles.overlayLabel}>
                    {uploadingFileName ? `正在上传「${uploadingFileName}」…` : "正在上传文件…"}
                  </div>
                </div>
              </div>,
              document.body
            )
          : null}
      </div>
    );
  }
);

export default DocumentFileUpload;
