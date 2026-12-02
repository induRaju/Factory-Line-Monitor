import { useEffect } from "react";

import { alertReceived, fetchOpenAlerts } from "../store/alertsSlice";
import { useAppDispatch } from "../store";
import { fetchMachines, telemetryReceived } from "../store/machinesSlice";
import { connectionChanged } from "../store/uiSlice";

/**
 * Subscribes to the server's event stream. EventSource reconnects on its own; after a
 * reconnect we refetch the full state, because events sent while disconnected are lost.
 */
export function useLiveUpdates(): void {
  const dispatch = useAppDispatch();

  useEffect(() => {
    let hadError = false;
    const source = new EventSource("/api/stream");

    source.onopen = () => {
      dispatch(connectionChanged("live"));
      if (hadError) {
        dispatch(fetchMachines());
        dispatch(fetchOpenAlerts());
        hadError = false;
      }
    };
    source.onerror = () => {
      hadError = true;
      dispatch(connectionChanged("reconnecting"));
    };
    source.addEventListener("telemetry", (e) => dispatch(telemetryReceived(JSON.parse((e as MessageEvent).data))));
    source.addEventListener("alert", (e) => dispatch(alertReceived(JSON.parse((e as MessageEvent).data))));

    return () => source.close();
  }, [dispatch]);
}
