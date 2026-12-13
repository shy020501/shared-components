import { useCallback, useId, useRef } from "react";
import { SearchSelection } from "@shared-components/search-selection";
import { DateTimePicker } from "@shared-components/date-time-picker";
import type { UploadQueue } from "@shared-components/file-upload";
import type { search, Period, Receipt, Room } from "./api";

type Fields = {
  custom: boolean;
  search: typeof search;
  rooms: Room[];
  setRooms: (value: Room[]) => void;
  period: Period | null;
  setPeriod: (value: Period | null) => void;
  equipment: boolean;
  setEquipment: (value: boolean) => void;
};

export function Schedule(props: Fields) {
  const { custom, rooms, setRooms, period, setPeriod, equipment, setEquipment } = props;
  const selection = <SearchSelection label="공간 검색" search={props.search}
    getId={room => room.id} getLabel={room => room.name} value={rooms} onChange={setRooms}
    renderItem={custom ? ({ item }) => <><strong>{item.name}</strong> · {item.id}</> : undefined}
    renderTag={custom ? ({ item }) => <strong>{item.name}</strong> : undefined} />;
  const calendar = <DateTimePicker mode="range" label="사용 기간"
    min="2030-06-01" max="2030-06-30" value={period} onChange={setPeriod}
    renderLayout={custom ? ({ picker, actions }) => <>{actions}{picker}</> : undefined} />;

  return <div className="schedule">
    <p>공간과 사용 기간을 선택하세요. 정비실은 마감됐습니다.</p>
    {custom ? <>{calendar}{selection}</> : <>{selection}{calendar}</>}
    <label><input type="checkbox" checked={equipment}
      onChange={e => setEquipment(e.target.checked)} /> 장비도 대여합니다</label>
  </div>;
}

const reasons: Record<string, string> = {
  count: "한 번에 한 파일만 선택하세요.", size: "4096 B를 초과했습니다.",
  type: "일반 텍스트(.txt) 파일만 가능합니다.", duplicate: "이미 등록한 파일입니다.",
  empty: "빈 파일입니다.",
};

export function Attachments({ queue, custom }: { queue: UploadQueue<Receipt>; custom: boolean }) {
  const help = useId();
  const picker = useRef<HTMLInputElement>(null);
  const restore = useCallback((node: HTMLButtonElement | null) => {
    if (node) return () => {
      if (node === node.ownerDocument.activeElement) picker.current?.focus();
    };
  }, []);
  const input = <div {...queue.dropProps} className="drop">
    <p id={help}>UTF-8 일반 텍스트(.txt) 1~4096 B 한 개를 선택하거나 놓으세요.
      새 파일을 등록하면 이전 파일을 교체합니다. 전송을 마쳐야 다음으로 이동합니다.</p>
    <input {...queue.inputProps} ref={picker} aria-label="계획서 선택" aria-describedby={help} />
  </div>;
  const list = <ul aria-label="첨부 목록" aria-live="polite">
    {queue.items.map(row => {
      const { id, file, status, attempt } = row;
      const active = status === "uploading" || status === "queued";
      const action = active ? "전송 취소" : "재시도";
      const label = { uploading: "전송 중", queued: "대기 중", cancelled: "취소됨",
        failed: "전송 실패 · 파일 내용을 확인하세요.", success: "수신 완료" }[status];
      return <li key={id}>
        <bdi>{file.name}</bdi> · {file.size} B · {attempt}차 · {label}
        {status === "uploading" && <progress aria-label="계획서 전송 중" />}
        {status === "success" && <code>{row.value.sha256}</code>}
        <div>
          {status !== "success" && <button type="button" ref={restore}
            onClick={() => active ? queue.cancel(id) : queue.retry(id)}>{action}</button>}
          <button type="button" ref={restore} onClick={() => queue.remove(id)}>첨부 제거</button>
        </div>
      </li>;
    })}
  </ul>;
  return <>
    {custom ? <>{list}{input}</> : <>{input}{list}</>}
    <div role="alert">{queue.rejections.map(({ id, name, code }) =>
      <p key={id}><bdi>{name}</bdi> · {reasons[code]}</p>)}</div>
  </>;
}
