import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";

import { api } from "../api";
import type { Alert, AlertMessage } from "../types";

type AlertsState = {
  open: Record<number, Alert>; // only alerts that are still active
  ackPending: Record<number, boolean>;
  error: string | null;
};

const initialState: AlertsState = { open: {}, ackPending: {}, error: null };

export const fetchOpenAlerts = createAsyncThunk("alerts/fetchOpen", () => api.openAlerts());

export const acknowledgeAlert = createAsyncThunk(
  "alerts/acknowledge",
  ({ id, by }: { id: number; by: string }) => api.acknowledge(id, by),
);

const alertsSlice = createSlice({
  name: "alerts",
  initialState,
  reducers: {
    alertReceived(state, action: PayloadAction<AlertMessage>) {
      const { event, alert } = action.payload;
      if (event === "cleared") delete state.open[alert.id];
      else if (!alert.clearedAt) state.open[alert.id] = alert; // raised or acknowledged
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchOpenAlerts.fulfilled, (state, action) => {
        state.open = Object.fromEntries(action.payload.map((a) => [a.id, a]));
      })
      .addCase(acknowledgeAlert.pending, (state, action) => {
        state.ackPending[action.meta.arg.id] = true;
        state.error = null;
      })
      .addCase(acknowledgeAlert.fulfilled, (state, action) => {
        delete state.ackPending[action.meta.arg.id];
        if (state.open[action.payload.id]) state.open[action.payload.id] = action.payload;
      })
      .addCase(acknowledgeAlert.rejected, (state, action) => {
        delete state.ackPending[action.meta.arg.id];
        state.error = action.error.message ?? "Could not acknowledge the alert";
      });
  },
});

export const { alertReceived } = alertsSlice.actions;
export default alertsSlice.reducer;
