import { useEffect, useState } from "react";

import { api } from "../api";
import { useAppDispatch, useAppSelector } from "../store";
import { machineSelected } from "../store/uiSlice";
import type { HistoryPoint } from "../types";
import { LineChart } from "./charts";

const RANGES = [15, 60, 360];

export function MachineDetail() {
  const dispatch = useAppDispatch();
  const id = useAppSelector((s) => s.ui.selectedMachineId);
  const machine = useAppSelector((s) => (id ? s.machines.byId[id] : undefined));
  const [minutes, setMinutes] = useState(15);
  const [points, setPoints] = useState<HistoryPoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false; // ignore a slow response for a machine we've already left
    setPoints(null);
    setError(null);
    const load = () =>
      api
        .history(id, minutes)
        .then((p) => !cancelled && setPoints(p))
        .catch((e: Error) => !cancelled && setError(e.message));
    load();
    const timer = setInterval(load, 10_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id, minutes]);

  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dispatch(machineSelected(null));
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, dispatch]);

  if (!id || !machine) return null;

  return (
    <div className="drawer-backdrop" onClick={() => dispatch(machineSelected(null))}>
      <section
        className="drawer"
        role="dialog"
        aria-label={`${machine.name} details`}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <div>
            <h2>{machine.name}</h2>
            <span className="muted">
              {machine.id} · {machine.type.replace(/_/g, " ")} · {machine.line}
            </span>
          </div>
          <button className="close" onClick={() => dispatch(machineSelected(null))} aria-label="Close">
            ×
          </button>
        </header>

        <div className="range">
          {RANGES.map((r) => (
            <button key={r} className={r === minutes ? "active" : ""} onClick={() => setMinutes(r)}>
              {r < 60 ? `${r} min` : `${r / 60} h`}
            </button>
          ))}
        </div>

        {error && <p className="error">{error}</p>}
        {!points && !error && <p className="muted">Loading...</p>}
        {points && (
          <>
            <LineChart
              title="Temperature (°C)"
              unit="°C"
              limit={machine.maxTemperatureC}
              points={points.map((p) => ({ ts: p.ts, value: p.temperatureC }))}
            />
            <LineChart
              title="Vibration (mm/s)"
              unit="mm/s"
              limit={machine.maxVibrationMmS}
              points={points.map((p) => ({ ts: p.ts, value: p.vibrationMmS }))}
            />
          </>
        )}
      </section>
    </div>
  );
}
