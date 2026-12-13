import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Stepper, type StepperStep } from "@shared-components/stepper";
import { useFileUpload } from "@shared-components/file-upload";
import * as api from "./api";
import type { Period, RequestData, Room } from "./api";
import { Attachments, Schedule } from "./Fields";
import "./style.css";

function Review({ data }: { data: RequestData }) {
  return <dl>
    <dt>공간 코드</dt><dd>{data.room}</dd>
    <dt>사용 기간</dt><dd>{data.period.start} – {data.period.end}</dd>
    <dt>대여 장비</dt><dd>{data.details ?? "없음"}</dd>
    <dt>계획서 수신 내역</dt>
    <dd>{data.attachment.bytes} B · {data.attachment.attempt}차 · SHA-256 <code>{data.attachment.sha256}</code></dd>
  </dl>;
}

function Confirmation({ setConfirmed }: { setConfirmed: (checked: boolean) => void }) {
  useLayoutEffect(() => () => setConfirmed(false), [setConfirmed]);
  return <label><input type="checkbox" required
    onChange={e => setConfirmed(e.target.checked)} /> 신청 내용을 확인했습니다 (필수)</label>;
}

type Props = { custom: boolean; service: typeof api };

function Application({ custom, service }: Props) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [period, setPeriod] = useState<Period | null>(null);
  const [equipment, setEquipment] = useState(false);
  const [details, setDetails] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [help, setHelp] = useState(false);
  const [result, setResult] = useState<"editing" | "sending" | "sent" | "unknown">("editing");
  const pending = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  useLayoutEffect(() => { heading.current?.focus(); }, [result]);

  const queue = useFileUpload({
    upload: service.upload, accept: ".txt", maxBytes: 4096, concurrency: 2,
    validate: file => !file.size ? "empty" : file.type !== "text/plain" ? "type" : null,
  });
  const file = queue.items[0];
  const booking = rooms.length && period ? { room: rooms[0].id, period, equipment } : null;
  const data = booking && file?.status === "success"
    ? { ...booking, details: equipment ? details.trim() : null, attachment: file.value }
    : null;

  function complete() {
    if (!data || !confirmed || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setResult("sending");
    service.submit(data, controller.signal).then(
      () => { if (!controller.signal.aborted) setResult("sent"); },
      () => { if (!controller.signal.aborted) setResult("unknown"); },
    );
  }

  // Display changes preserve validation. Only committed fields affect revisions.
  const steps: StepperStep[] = [{
    id: "schedule", label: "공간과 기간",
    revision: JSON.stringify([rooms[0]?.id, period, equipment]),
    validate: signal => !!booking && service.available(booking, signal),
  }];
  if (equipment) steps.push({
    id: "equipment", label: "장비 대여", revision: details,
    validate: () => !!details.trim(),
  });
  steps.push({
    id: "plan", label: "계획서",
    revision: JSON.stringify([file?.id, file?.attempt, file?.status]),
    validate: () => file?.status === "success",
  }, { id: "review", label: "최종 확인", revision: Number(confirmed), validate: () => !!data && confirmed });

  if (result !== "editing") return <section>
    <h2 key={result} tabIndex={-1} ref={heading}>{result === "sent" ? "신청이 접수됐습니다"
      : result === "sending" ? "제출 중" : "접수 여부를 확인할 수 없습니다. 재신청 전에 확인하세요."}</h2>
    {data && <Review data={data} />}
  </section>;

  return <>
    <button type="button" aria-expanded={help} onClick={() => setHelp(!help)}>신청 안내</button>
    {help && <p>2030년 6월 한 달 동안 신청할 수 있습니다. 정비실은 예약이 마감됐습니다.</p>}
    <Stepper steps={steps} orientation={custom ? "vertical" : "horizontal"}
      messages={{ finish: "신청 제출", validationError: "입력과 신청 가능 여부를 확인한 뒤 다시 시도하세요." }}
      onComplete={complete}
      renderStep={id => {
        if (id === "schedule") return <Schedule search={service.search} {...{
          custom, rooms, setRooms, period, setPeriod, equipment, setEquipment,
        }} />;
        if (id === "equipment") return <label>대여 장비 (필수)
          <input type="text" maxLength={80} required value={details} onChange={e => setDetails(e.target.value)} />
        </label>;
        if (id === "plan") return <Attachments queue={queue} custom={custom} />;
        return data && <>
          <Review data={data} />
          <Confirmation setConfirmed={setConfirmed} />
        </>;
      }} />
  </>;
}

export function App({ custom = false, service = api }: Partial<Props>) {
  const [open, setOpen] = useState(true);
  // The next mouse-down can land on an entirely different element after navigation.
  const fromButton = useRef(false);
  function stopRepeatedClick(event: MouseEvent) {
    if (event.type === "mousedown" && event.detail === 1) {
      fromButton.current = event.target instanceof Element && !!event.target.closest("button");
    }
    if (event.detail > 1 && fromButton.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return <main className="intake" onClickCapture={stopRepeatedClick} onMouseDownCapture={stopRepeatedClick}
    onKeyDownCapture={event => {
      if (event.repeat && (event.key === "Enter" || event.key === " ") &&
          event.target instanceof HTMLButtonElement) {
        event.preventDefault();
        event.stopPropagation();
      }
    }}>
    <header>
      <div><small>2030년 6월 · {custom ? "맞춤" : "기본"} 화면</small><h1>창작 공간 신청</h1></div>
      <button type="button" onClick={() => setOpen(!open)}>{open ? "신청 닫기" : "새 신청"}</button>
    </header>
    {open && <Application custom={custom} service={service} />}
  </main>;
}
