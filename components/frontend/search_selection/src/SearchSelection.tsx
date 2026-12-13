import type { ReactNode } from "react";
import { useSearchSelection, type SearchSelectionConfig } from "./useSearchSelection";
import "./selection.css";

export type SearchSelectionProps<T> = SearchSelectionConfig<T> & {
  label: string;
  className?: string;
  renderItem?: (state: {
    item: T;
    active: boolean;
    selected: boolean;
    disabled: boolean;
  }) => ReactNode;
  renderTag?: (state: { item: T }) => ReactNode;
};

export function SearchSelection<T>(props: SearchSelectionProps<T>) {
  const { label, className, getId, getLabel, renderItem, renderTag, value } = props;
  if (
    typeof label !== "string" || !label.trim() ||
    (className !== undefined && typeof className !== "string") ||
    (renderItem !== undefined && typeof renderItem !== "function") ||
    (renderTag !== undefined && typeof renderTag !== "function")
  ) throw new TypeError("Invalid search selection presentation");

  const state = useSearchSelection(props);
  const message = {
    loading: "검색 중",
    error: "검색할 수 없습니다. 검색어를 바꿔 주세요.",
    empty: "검색 결과 없음",
    ready: "검색 결과 " + state.options.length + "개",
  }[state.status];

  return (
    <div className={className} data-sc-selection="">
      <label htmlFor={state.inputProps.id}>{label}</label>
      <input {...state.inputProps} />
      <div className="sc-selection-tags">
        {value.map(item => (
          <button key={getId(item)} {...state.getRemoveProps(item)}>
            {renderTag ? renderTag({ item }) : getLabel(item)}
            <span aria-hidden="true"> ×</span>
          </button>
        ))}
      </div>
      <div role="status">{state.inputProps["aria-expanded"] ? message : ""}</div>
      <ul {...state.listProps} aria-label={label}>
        {state.options.map(item => {
          const id = getId(item);
          const option = state.getOptionProps(item);
          const selected = option["aria-selected"] === true;
          const disabled = option["aria-disabled"] === true;
          const active = state.activeId === id;
          return (
            <li key={id} {...option} data-active={active}>
              {selected && <span aria-hidden="true">✓ </span>}
              {renderItem ? renderItem({ item, active, selected, disabled }) : getLabel(item)}
              {disabled && <span> (선택 불가)</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
