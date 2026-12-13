import { useState } from "react";
import {
  SearchSelection, useSearchSelection, type SearchSelectionProps,
} from "@shared-components/search-selection";

export type Team = { id: string; name: string; archived?: boolean };

export const teams: Team[] = [
  { id: "a", name: "기획" },
  { id: "b", name: "운영", archived: true },
  { id: "c", name: "개발" },
];

export const searchTeams = async (query: string, signal: AbortSignal) => {
  signal.throwIfAborted();
  return teams.filter(team => team.name.includes(query));
};

// The host puts the tags first, names the controls and draws each option as a card.
function Cards(props: SearchSelectionProps<Team>) {
  const s = useSearchSelection(props);
  return (
    <section style={{ overflowWrap: "anywhere" }}>
      <div style={{ maxHeight: "20dvh", overflow: "auto", padding: 3 }}>
        {props.value.map(item => (
          <button key={item.id} {...s.getRemoveProps(item)}
            style={{ maxWidth: "100%", overflowWrap: "anywhere" }}>
            {props.renderTag?.({ item })} 삭제
          </button>
        ))}
      </div>
      <div role="status">
        {s.showStatus && {
          ready: "검색 결과 " + s.options.length + "개",
          loading: "검색 중", empty: "검색 결과 없음", error: "검색 오류 · 검색어를 바꿔 주세요.",
        }[s.status]}
      </div>
      <ul {...s.listProps} aria-label={props.label} style={{
        padding: 0, listStyle: "none", margin: "4px 0", maxHeight: "35dvh", overflow: "auto",
      }}>
        {s.options.map(item => {
          const option = s.getOptionProps(item);
          const active = s.activeId === item.id;
          return (
            <li {...option} key={item.id}
              style={{ padding: 8, border: active ? "2px solid Highlight" : "2px solid gray" }}>
              {props.renderItem?.({
                item, active, selected: option["aria-selected"] === true,
                disabled: option["aria-disabled"] === true,
              })}
            </li>
          );
        })}
      </ul>
      <label htmlFor={s.inputProps.id}>{props.label}</label>
      <input {...s.inputProps} style={{ display: "block", boxSizing: "border-box", width: "100%", scrollMarginBlock: 4 }} />
    </section>
  );
}

export function Extended({ mode, search = searchTeams }: {
  mode: "default" | "slots" | "cards";
  search?: typeof searchTeams;
}) {
  const [value, setValue] = useState<Team[]>([]);
  const [changes, setChanges] = useState(0);
  const props: SearchSelectionProps<Team> = {
    label: "팀", getId: team => team.id, getLabel: team => team.name,
    multiple: true, value, search, isDisabled: team => !!team.archived,
    onChange(next) {
      setValue(next);
      setChanges(count => count + 1);
    },
  };
  const slots: SearchSelectionProps<Team> = {
    ...props,
    renderItem: ({ item, active, disabled, selected }) => (
      <strong>{active && "→ "}{item.name} · {disabled ? "보관됨" : selected ? "선택됨" : item.id}</strong>
    ),
    getRemoveLabel: item => "#" + item.name + (mode === "cards" ? " 삭제" : " 제거"),
    renderTag: ({ item }) => <em>#{item.name}</em>,
  };
  return (
    <>
      {mode === "cards" ? <Cards {...slots} /> :
        <SearchSelection {...(mode === "default" ? props : slots)} className="team-picker" />}
      <p data-changes={changes}>선택 ID {value.map(team => team.id).join(",")}</p>
    </>
  );
}
