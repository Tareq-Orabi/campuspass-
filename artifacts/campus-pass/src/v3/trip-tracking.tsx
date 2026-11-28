import { useEffect, useRef, useState } from "react";
import { LocateFixed } from "lucide-react";
import { api, LIVE, useRuntime } from "./account";
import type { VehicleRun } from "./domain";

export type RoadPoint = [lng: number, lat: number];
type RoadRoute = {
  coordinates: RoadPoint[];
  durationSeconds: number;
  distanceMeters: number;
};
type RouteResponse = {
  route: RoadRoute | null;
  previewAvailable: boolean;
  routingConfigured?: boolean;
};
type TrackingResponse = {
  position: RoadPoint | null;
  capturedAt?: number;
  etaSeconds?: number | null;
  approach?: RoadPoint[] | null;
  simulated?: boolean;
  target?: "pickup" | "destination";
};

const runPath = (id: string) => `/api/v3/runs/${encodeURIComponent(id)}`;

function withinTrackingWindow(run: VehicleRun, now: string) {
  const time = Date.parse(now);
  return (
    ["accepted", "dispatched"].includes(run.status) &&
    time >= Date.parse(run.starts) - 30 * 60_000 &&
    time <= Date.parse(run.ends) + 60 * 60_000
  );
}

export function useRoadNavigation(
  run: VehicleRun,
  now: string,
  pinKey: string,
) {
  const [planned, setPlanned] = useState<{
    key: string;
    data: RouteResponse;
  } | null>(null);
  const [tracking, setTracking] = useState<{
    id: string;
    data: TrackingResponse;
  } | null>(null);
  const [demo, setDemo] = useState<{ id: string; started: number } | null>(
    null,
  );
  const routeKey = `${run.id}:${pinKey}`;
  const demoStart = demo?.id === run.id ? demo.started : null;
  const active = LIVE && withinTrackingWindow(run, now);
  const path = runPath(run.id);

  useEffect(() => {
    if (!LIVE || !pinKey) return;
    let mounted = true;
    let retry: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const data: RouteResponse = await api(
          `${path}/road-route`,
          undefined,
          "GET",
          8500,
        );
        if (!mounted) return;
        setPlanned({ key: routeKey, data });
        if (!data.route && data.routingConfigured)
          retry = setTimeout(load, 30_000);
      } catch {
        if (!mounted) return;
        setPlanned({
          key: routeKey,
          data: { route: null, previewAvailable: false },
        });
        retry = setTimeout(load, 30_000);
      }
    };
    void load();
    return () => {
      mounted = false;
      clearTimeout(retry);
    };
  }, [path, pinKey, routeKey]);

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    setTracking(null);
    if (!active && demoStart === null) return;
    const refresh = async () => {
      const elapsed =
        demoStart === null
          ? null
          : Math.min(90, Math.floor((Date.now() - demoStart) / 1000));
      try {
        const query = elapsed === null ? "" : `?preview=${elapsed}`;
        const data: TrackingResponse = await api(
          `${path}/tracking${query}`,
          undefined,
          "GET",
          8500,
        );
        if (mounted) setTracking({ id: run.id, data });
      } catch {
        if (mounted) setTracking(null);
      }
      if (mounted && elapsed !== 90)
        timer = setTimeout(refresh, elapsed === null ? 8_000 : 2500);
    };
    void refresh();
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [path, run.id, active, demoStart]);

  return {
    route: planned?.key === routeKey ? planned.data.route : undefined,
    previewAvailable:
      planned?.key === routeKey && planned.data.previewAvailable,
    tracking:
      (active || demoStart !== null) && tracking?.id === run.id
        ? tracking.data
        : null,
    demoActive: demoStart !== null,
    toggleDemo: () =>
      setDemo(demoStart !== null ? null : { id: run.id, started: Date.now() }),
  };
}

export function CaptainLocationSharing({
  run,
  now,
}: {
  run: VehicleRun;
  now: string;
}) {
  const runtime = useRuntime();
  const allowed =
    LIVE && runtime.mode === "live" && withinTrackingWindow(run, now);
  const path = runPath(run.id);
  const [sharing, setSharing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [message, setMessage] = useState("");
  const stop = useRef<(() => Promise<boolean>) | null>(null);

  useEffect(() => {
    setSharing(false);
    setStopping(false);
    setMessage("");
    return () => {
      void stop.current?.();
      stop.current = null;
    };
  }, [path, allowed]);

  function start() {
    if (!navigator.geolocation) {
      setMessage("This browser does not provide GPS.");
      return;
    }
    if (!window.isSecureContext) {
      setMessage("Open Campus Pass over HTTPS to share your position.");
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let sending: Promise<unknown> = Promise.resolve();
    let sentPosition = false;
    stop.current = async () => {
      active = false;
      clearTimeout(timer);
      await sending.catch(() => {});
      if (!sentPosition) return true;
      return api(`${path}/tracking/stop`, {}, "POST", 8000).then(
        () => true,
        () => false,
      );
    };
    setSharing(true);
    setMessage("Waiting for a GPS fix…");
    const fix = () => {
      if (!active) return;
      navigator.geolocation.getCurrentPosition(
        ({ coords, timestamp }) => {
          if (!active) return;
          if (coords.accuracy > 200) {
            setMessage("GPS is imprecise. Move to an open area.");
            timer = setTimeout(fix, 8000);
            return;
          }
          sentPosition = true;
          sending = api(
            `${path}/tracking/position`,
            {
              lat: coords.latitude,
              lng: coords.longitude,
              accuracy: coords.accuracy,
              capturedAt: timestamp,
            },
            "POST",
            8000,
          );
          void sending
            .then(() => {
              if (active) setMessage("Sharing your position with this ride.");
            })
            .catch((error: Error) => {
              if (active)
                setMessage(error.message || "Could not share your position.");
            })
            .finally(() => {
              if (active) timer = setTimeout(fix, 8000);
            });
        },
        (error) => {
          if (!active) return;
          if (error.code === error.PERMISSION_DENIED) {
            setMessage(
              "Allow location access in your browser to share your position.",
            );
            setSharing(false);
            void stop.current?.();
            stop.current = null;
          } else {
            setMessage("Waiting for a GPS fix…");
            timer = setTimeout(fix, 8000);
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 },
      );
    };
    fix();
  }

  if (!allowed) return null;
  return (
    <div className="captain-sharing">
      <button
        type="button"
        className={sharing ? "secondary wide" : "primary wide"}
        disabled={stopping}
        onClick={async () => {
          if (!sharing) {
            start();
            return;
          }
          const stopSharing = stop.current;
          stop.current = null;
          setStopping(true);
          const stopped = await stopSharing?.();
          setSharing(false);
          setStopping(false);
          setMessage(
            stopped === false
              ? "GPS updates stopped on this device. The last position expires automatically."
              : "Location sharing stopped.",
          );
        }}
      >
        <LocateFixed size={17} />
        {stopping
          ? "Stopping…"
          : sharing
            ? "Stop sharing location"
            : "Share my live location"}
      </button>
      <p aria-live="polite">
        {message ||
          "Shares your GPS with the passengers on this ride while this page is open."}
      </p>
    </div>
  );
}
