import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";

import { api } from "../api";
import type { MachineSummary, Telemetry } from "../types";

export const SPARKLINE_POINTS = 60;

type MachinesState = {
  byId: Record<string, MachineSummary>;
  order: string[];
  // Recent temperatures per machine, newest last, for the card sparklines.
  recentTemps: Record<string, number[]>;
  status: "idle" | "loading" | "ready" | "failed";
  error: string | null;
};

const initialState: MachinesState = { byId: {}, order: [], recentTemps: {}, status: "idle", error: null };

export const fetchMachines = createAsyncThunk("machines/fetch", () => api.machines());

const machinesSlice = createSlice({
  name: "machines",
  initialState,
  reducers: {
    telemetryReceived(state, action: PayloadAction<Telemetry>) {
      const { machineId, ...reading } = action.payload;
      const machine = state.byId[machineId];
      if (!machine) return; // a machine added after page load shows up on the next refresh
      // Ignore out-of-order readings so the card never jumps back in time.
      if (machine.latest && machine.latest.ts > reading.ts) return;
      machine.latest = reading;
      const temps = (state.recentTemps[machineId] ??= []);
      temps.push(reading.temperatureC);
      if (temps.length > SPARKLINE_POINTS) temps.shift();
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchMachines.pending, (state) => {
        if (state.status === "idle") state.status = "loading";
      })
      .addCase(fetchMachines.fulfilled, (state, action) => {
        state.status = "ready";
        state.error = null;
        state.order = action.payload.map((m) => m.id);
        for (const m of action.payload) state.byId[m.id] = m;
      })
      .addCase(fetchMachines.rejected, (state, action) => {
        state.status = "failed";
        state.error = action.error.message ?? "Could not load machines";
      });
  },
});

export const { telemetryReceived } = machinesSlice.actions;
export default machinesSlice.reducer;
