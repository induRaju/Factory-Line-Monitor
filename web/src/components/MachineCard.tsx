import { machineHealth, useAppDispatch, useAppSelector } from "../store";
import { machineSelected } from "../store/uiSlice";
import type { Alert, MachineSummary } from "../types";
import { Sparkline } from "./charts";

const HEALTH_LABEL = { critical: "Critical", warning: "Warning", ok: "Running", "no-data": "No data" } as const;

export function MachineCard({ machine, alerts }: { machine: MachineSummary; alerts: Alert[] }) {
  const dispatch = useAppDispatch();
  const temps = useAppSelector((s) => s.machines.recentTemps[machine.id]) ?? [];
  const health = machineHealth(machine, alerts);
  const latest = machine.latest;
  const state = latest?.state === "fault" ? "Fault" : HEALTH_LABEL[health];

  return (
    <button
      className={`machine-card health-${health}`}
      onClick={() => dispatch(machineSelected(machine.id))}
      data-testid={`machine-${machine.id}`}
    >
      <header>
        <div>
          <h3>{machine.name}</h3>
          <span className="muted">{machine.id}</span>
        </div>
        <span className={`pill pill-${health}`}>{state}</span>
      </header>

      <dl className="readings">
        <div>
          <dt>Temp</dt>
          <dd className={latest && latest.temperatureC > machine.maxTemperatureC ? "over" : undefined}>
            {latest ? `${latest.temperatureC.toFixed(1)} °C` : "-"}
          </dd>
        </div>
        <div>
          <dt>Vibration</dt>
          <dd className={latest && latest.vibrationMmS > machine.maxVibrationMmS ? "over" : undefined}>
            {latest ? `${latest.vibrationMmS.toFixed(1)} mm/s` : "-"}
          </dd>
        </div>
        <div>
          <dt>Parts / hr</dt>
          <dd>{machine.partsLastHour}</dd>
        </div>
      </dl>

      <Sparkline values={temps} limit={machine.maxTemperatureC} label={`${machine.name} temperature trend`} />

      {alerts.length > 0 && (
        <p className="card-alert">
          {alerts.length} open alert{alerts.length > 1 ? "s" : ""}: {alerts[0].type.replace(/_/g, " ").toLowerCase()}
        </p>
      )}
    </button>
  );
}
