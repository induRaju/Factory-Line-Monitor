import { selectOpenAlerts, useAppDispatch, useAppSelector } from "../store";
import { acknowledgeAlert } from "../store/alertsSlice";
import { machineSelected, operatorChanged } from "../store/uiSlice";

function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

export function AlertsPanel() {
  const dispatch = useAppDispatch();
  const alerts = useAppSelector(selectOpenAlerts);
  const pending = useAppSelector((s) => s.alerts.ackPending);
  const error = useAppSelector((s) => s.alerts.error);
  const operator = useAppSelector((s) => s.ui.operator);
  const machines = useAppSelector((s) => s.machines.byId);

  return (
    <aside className="alerts-panel" aria-label="Open alerts">
      <header>
        <h2>Open alerts ({alerts.length})</h2>
        <label className="operator">
          Acknowledging as
          <input
            value={operator}
            onChange={(e) => dispatch(operatorChanged(e.target.value))}
            placeholder="Your name"
            aria-label="Operator name"
          />
        </label>
      </header>
      {error && <p className="error">{error}</p>}
      {alerts.length === 0 && <p className="muted">All machines are within limits.</p>}
      <ul>
        {alerts.map((a) => (
          <li key={a.id} className={`alert alert-${a.severity}`} data-testid={`alert-${a.id}`}>
            <div className="alert-head">
              <button className="link" onClick={() => dispatch(machineSelected(a.machineId))}>
                {machines[a.machineId]?.name ?? a.machineId}
              </button>
              <span className={`pill pill-${a.severity}`}>{a.severity}</span>
            </div>
            <p>{a.message}</p>
            <div className="alert-foot">
              <span className="muted">{timeAgo(a.raisedAt)}</span>
              {a.acknowledgedBy ? (
                <span className="acked">Acknowledged by {a.acknowledgedBy}</span>
              ) : (
                <button
                  disabled={!operator.trim() || pending[a.id]}
                  title={operator.trim() ? undefined : "Enter your name first"}
                  onClick={() => dispatch(acknowledgeAlert({ id: a.id, by: operator.trim() }))}
                >
                  {pending[a.id] ? "Saving..." : "Acknowledge"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}
