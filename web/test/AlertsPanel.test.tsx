import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";

import { AlertsPanel } from "../src/components/AlertsPanel";
import { makeStore } from "../src/store";
import { alertReceived } from "../src/store/alertsSlice";
import type { Alert } from "../src/types";

const alert: Alert = {
  id: 7,
  machineId: "press-01",
  type: "HIGH_VIBRATION",
  severity: "warning",
  message: "Stamping Press average vibration 14.2 mm/s is above the 11.2 mm/s limit",
  value: 14.2,
  raisedAt: new Date().toISOString(),
  clearedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
};

function renderPanel() {
  const store = makeStore();
  store.dispatch(alertReceived({ event: "raised", alert }));
  render(
    <Provider store={store}>
      <AlertsPanel />
    </Provider>,
  );
  return store;
}

afterEach(() => jest.restoreAllMocks());

test("requires an operator name before acknowledging", () => {
  renderPanel();
  expect(screen.getByText(/average vibration 14.2/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Acknowledge" })).toBeDisabled();
});

test("acknowledges an alert through the API", async () => {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ ...alert, acknowledgedBy: "Indu", acknowledgedAt: new Date().toISOString() }),
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  renderPanel();
  fireEvent.change(screen.getByLabelText("Operator name"), { target: { value: "Indu" } });
  fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));

  await waitFor(() => expect(screen.getByText("Acknowledged by Indu")).toBeInTheDocument());
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/alerts/7/ack",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ by: "Indu" }) }),
  );
});
