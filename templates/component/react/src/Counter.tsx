import { useState } from "react";
import "./counter.css";

export type CounterProps = { label: string };

export function Counter({ label }: CounterProps) {
  const [count, setCount] = useState(0);
  return <button className="sc-counter" onClick={() => setCount(count + 1)}>
    {label} {count}
  </button>;
}
