import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { SparkIcon } from "@/components/icons/Icon";
import styles from "./HomeSplash.module.css";

const SPLASH_HOLD_MS = 1750;
const SPLASH_EXIT_MS = 520;
const REDUCED_MOTION_HOLD_MS = 450;

type MoteConfig = {
  tx: string;
  ty: string;
  size: string;
  delay: string;
};

const LIGHT_MOTES: MoteConfig[] = [
  { tx: "-96px", ty: "-64px", size: "5px", delay: "0.22s" },
  { tx: "108px", ty: "-52px", size: "6px", delay: "0.28s" },
  { tx: "-124px", ty: "26px", size: "4px", delay: "0.35s" },
  { tx: "132px", ty: "38px", size: "5px", delay: "0.31s" },
  { tx: "-58px", ty: "-116px", size: "4px", delay: "0.4s" },
  { tx: "66px", ty: "-104px", size: "5px", delay: "0.38s" },
  { tx: "22px", ty: "92px", size: "4px", delay: "0.44s" }
];

// Plays once per browser page load when opening the home page,
// avoiding repetitive overlays when navigating back from subpages.
let hasPlayedHomeSplash = false;

const HomeSplash = () => {
  const [visible, setVisible] = useState<boolean>(() => !hasPlayedHomeSplash);
  const [exiting, setExiting] = useState(false);
  const closingRef = useRef(false);

  const dismiss = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    hasPlayedHomeSplash = true;
    setExiting(true);
  }, []);

  useEffect(() => {
    if (!visible) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const markPlayedTimer = window.setTimeout(() => {
      hasPlayedHomeSplash = true;
    }, 240);

    const holdTimer = window.setTimeout(
      dismiss,
      prefersReducedMotion ? REDUCED_MOTION_HOLD_MS : SPLASH_HOLD_MS
    );

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        dismiss();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(markPlayedTimer);
      window.clearTimeout(holdTimer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [visible, dismiss]);

  useEffect(() => {
    if (!exiting) return;
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, SPLASH_EXIT_MS);

    return () => window.clearTimeout(hideTimer);
  }, [exiting]);

  if (!visible) return null;

  return (
    <div
      className={`${styles.overlay} ${exiting ? styles.overlayExiting : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="知光开屏动画"
      onClick={dismiss}
    >
      <div className={styles.ambientGlow} aria-hidden="true" />
      <div className={`${styles.ring} ${styles.ringInner}`} aria-hidden="true" />
      <div className={`${styles.ring} ${styles.ringOuter}`} aria-hidden="true" />

      <div className={styles.motes} aria-hidden="true">
        {LIGHT_MOTES.map((mote, index) => (
          <span
            key={index}
            className={styles.mote}
            style={
              {
                "--tx": mote.tx,
                "--ty": mote.ty,
                "--size": mote.size,
                "--delay": mote.delay
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className={styles.centerStage}>
        <div className={styles.emblemWrap}>
          <div className={styles.emblemAura} aria-hidden="true" />
          <div className={styles.emblem}>
            <SparkIcon className={styles.spark} width={40} height={40} stroke="none" fill="currentColor" />
          </div>
        </div>

        <div className={styles.titleMask}>
          <h2 className={styles.title}>知光</h2>
        </div>

        <div className={styles.rule} aria-hidden="true" />
        <p className={styles.tagline}>让知识发光</p>
        <span className={styles.enCaption}>ZHIGUANG</span>
      </div>

      <button
        type="button"
        className={styles.skipButton}
        aria-label="跳过开屏动画"
        onClick={(event) => {
          event.stopPropagation();
          dismiss();
        }}
      >
        跳过
      </button>
    </div>
  );
};

export default HomeSplash;
