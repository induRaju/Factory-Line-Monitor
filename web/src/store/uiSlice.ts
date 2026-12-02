import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export type Connection = "connecting" | "live" | "reconnecting";

type UiState = { connection: Connection; selectedMachineId: string | null; operator: string };

const initialState: UiState = { connection: "connecting", selectedMachineId: null, operator: "" };

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    connectionChanged(state, action: PayloadAction<Connection>) {
      state.connection = action.payload;
    },
    machineSelected(state, action: PayloadAction<string | null>) {
      state.selectedMachineId = action.payload;
    },
    operatorChanged(state, action: PayloadAction<string>) {
      state.operator = action.payload;
    },
  },
});

export const { connectionChanged, machineSelected, operatorChanged } = uiSlice.actions;
export default uiSlice.reducer;
