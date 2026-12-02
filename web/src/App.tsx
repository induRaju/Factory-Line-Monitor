import { useEffect } from "react";

import { AlertsPanel } from "./components/AlertsPanel";
import { MachineCard } from "./components/MachineCard";
import { MachineDetail } from "./components/MachineDetail";
import { useLiveUpdates } from "./hooks/useLiveUpdates";
import { selectAlertsByMachine, selectLineSummary, selectMachines, useAppDispatch, useAppSelector } from "./store";
import { fetchOpenAlerts } from "./store/alertsSlice";
import { fetchMachines } from "./store/machinesSlice";

const CONNECTION_LABEL = { connecting: "Connecting", live: "Live", reconnecting: "Reconnecting" } as const;

export function App() {
  const dispatch = useAppDispatch();
  const machines = useAppSelector(selectMachines);
  const alertsByMachine = useAppSelector(selectAlertsByMachine);
  const summary = useAppSelector(selectLineSummary);
  const status = useAppSelector((s) => s.machines.status);
  const error = useAppSelector((s) => s.machines.error);
  const connection = useAppSelector((s) => s.ui.connection);

  useEffect(() => {
    dispatch(fetchMachines());
    dispatch(fetchOpenAlerts());
    // Parts-per-hour is computed by the server; refresh it once a minute.
    const timer = setInterval(() => dispatch(fetchMachines()), 60_000);
    return () => clearInterval(timer);
  }, [dispatch]);

  useLiveUpdates();

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>Factory Line Monitor</h1>
          <span className="muted">Line 1 · {summary.partsLastHour} parts in the last hour</span>
        </div>
        <div className="summary">
          <span className="count count-critical">{summary.counts.critical} critical</span>
          <span className="count count-warning">{summary.counts.warning} warning</span>
          <span className="count count-ok">{summary.counts.ok} running</span>
          <span className={`connection connection-${connection}`} data-testid="connection">
            {CONNECTION_LABEL[connection]}
          </span>
        </div>
      </header>

      <main className="layout">
        <section className="grid" aria-label="Machines">
          {status === "loading" && <p className="muted">Loading machines...</p>}
          {status === "failed" && <p className="error">Can't reach the API: {error}</p>}
          {machines.map((m) => (
            <MachineCard key={m.id} machine={m} alerts={alertsByMachine[m.id] ?? []} />
          ))}
        </section>
        <AlertsPanel />
      </main>

      <MachineDetail />
    </div>
  );
}
