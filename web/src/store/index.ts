import { combineReducers, configureStore, createSelector } from "@reduxjs/toolkit";
import { useDispatch, useSelector } from "react-redux";

import type { Alert, Health, MachineSummary } from "../types";
import alerts from "./alertsSlice";
import machines from "./machinesSlice";
import ui from "./uiSlice";

const rootReducer = combineReducers({ machines, alerts, ui });
export type RootState = ReturnType<typeof rootReducer>;

export function makeStore(preloadedState?: Partial<RootState>) {
  return configureStore({ reducer: rootReducer, preloadedState });
}
export type AppStore = ReturnType<typeof makeStore>;
export type AppDispatch = AppStore["dispatch"];

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();

// Selectors. createSelector memoizes, so components only re-render when their inputs change.

const severityRank = { critical: 0, warning: 1 } as const;

export const selectOpenAlerts = createSelector([(s: RootState) => s.alerts.open], (open): Alert[] =>
  Object.values(open).sort(
    (a, b) => severityRank[a.severity] - severityRank[b.severity] || b.raisedAt.localeCompare(a.raisedAt),
  ),
);

export const selectAlertsByMachine = createSelector([selectOpenAlerts], (alerts) => {
  const byMachine: Record<string, Alert[]> = {};
  for (const a of alerts) (byMachine[a.machineId] ??= []).push(a);
  return byMachine;
});

export function machineHealth(machine: MachineSummary, openAlerts: Alert[] = []): Health {
  if (openAlerts.some((a) => a.severity === "critical")) return "critical";
  if (openAlerts.length > 0) return "warning";
  if (!machine.latest) return "no-data";
  return "ok";
}

export const selectMachines = createSelector(
  [(s: RootState) => s.machines.order, (s: RootState) => s.machines.byId],
  (order, byId) => order.map((id) => byId[id]),
);

export const selectLineSummary = createSelector([selectMachines, selectAlertsByMachine], (machines, alertsBy) => {
  const counts = { critical: 0, warning: 0, ok: 0, "no-data": 0 } as Record<Health, number>;
  for (const m of machines) counts[machineHealth(m, alertsBy[m.id])]++;
  return { counts, partsLastHour: machines.reduce((sum, m) => sum + m.partsLastHour, 0) };
});
