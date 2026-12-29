import { useState, type ChangeEvent } from "react";
import { CloseIcon, SearchIcon } from "@/components/icons/Icon";
import styles from "./SearchBar.module.css";

type SearchBarProps = {
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  onClear?: () => void;
  buttonLabel?: string;
  suggestions?: string[];
  suggestLoading?: boolean;
  onSuggestionClick?: (value: string) => void;
};

const SearchBar = ({ placeholder, value, onChange, onSubmit, onClear, buttonLabel = "搜索", suggestions = [], suggestLoading = false, onSuggestionClick }: SearchBarProps) => {
  const [focused, setFocused] = useState(false);
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(event.target.value);
  };

  const handleClear = () => {
    if (onClear) {
      onClear();
    } else {
      onChange("");
    }
    setFocused(false);
  };

  return (
    <div className={styles.wrapper}>
      <SearchIcon width={20} height={20} strokeWidth={1.8} />
      <input
        className={styles.input}
        value={value}
        placeholder={placeholder}
        onChange={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            onSubmit?.();
          }
        }}
      />
      {value.length > 0 && (
        <button
          className={styles.clearButton}
          type="button"
          aria-label="清空搜索"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
        >
          <CloseIcon width={16} height={16} strokeWidth={2} />
        </button>
      )}
      <button className={styles.button} type="button" onClick={onSubmit}>
        {buttonLabel}
      </button>

      {focused && (value?.trim()?.length ?? 0) > 0 && (
        <div className={styles.dropdown}>
          {suggestLoading ? (
            <div className={styles.dropdownEmpty}>加载中…</div>
          ) : suggestions?.length ? (
            suggestions.map((s) => (
              <div
                key={s}
                className={styles.dropdownItem}
                onMouseDown={() => onSuggestionClick?.(s)}
              >
                {s}
              </div>
            ))
          ) : (
            <div className={styles.dropdownEmpty}>无联想结果</div>
          )}
        </div>
      )}
    </div>
  );
};

export default SearchBar;
