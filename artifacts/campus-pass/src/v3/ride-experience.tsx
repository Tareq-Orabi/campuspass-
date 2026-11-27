import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addCampusBasemap } from "./campus-basemap";
import {
  Bell,
  CalendarDays,
  CarFront,
  Check,
  Clock3,
  GraduationCap,
  Home,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  Compass,
  LocateFixed,
  ArrowRight,
  Navigation,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { useCampus } from "./adapter";
import { date, time, type SeatBooking, type VehicleRun } from "./domain";
import { pickupStop, rideStage, visibleStops } from "./journey-ui";
import {
  CaptainLocationSharing,
  useRoadNavigation,
  type RoadPoint,
} from "./trip-tracking";

const roadLatLng = ([lng, lat]: RoadPoint): L.LatLngTuple => [lat, lng];
const fitOptions = {
  paddingTopLeft: [36, 73] as L.PointTuple,
  paddingBottomRight: [48, 55] as L.PointTuple,
  maxZoom: 15,
};
const captainIcon = () =>
  L.divIcon({
    className: "captain-map-icon",
    html: '<span><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17v2m14-2v2M4 13l2-5a2 2 0 0 1 2-1h8a2 2 0 0 1 2 1l2 5M4 13h16v4H4zM7 15h1m8 0h1"/></svg></span>',
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });

export function JourneyMap({ run }: { run: VehicleRun }) {
  const { now } = useCampus();
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const plannedLayer = useRef<L.LayerGroup | null>(null);
  const approachLayer = useRef<L.LayerGroup | null>(null);
  const captainMarker = useRef<L.Marker | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const stops = useMemo(
    () =>
      visibleStops(run).filter(
        (stop) =>
          stop.location &&
          Number.isFinite(stop.location.lat) &&
          Number.isFinite(stop.location.lng),
      ),
    [run],
  );
  const pointsKey = JSON.stringify(
    stops.map((stop) => [
      stop.id,
      stop.label,
      stop.location,
      run.pickedUp.includes(stop.seatId || ""),
    ]),
  );
  const pinKey =
    stops.length > 1 ? JSON.stringify(stops.map((stop) => stop.location)) : "";
  const { route, previewAvailable, tracking, toggleDemo, demoActive } =
    useRoadNavigation(run, now, pinKey);
  const captainPosition = tracking?.position;
  const remaining = tracking?.etaSeconds;
  const nextTarget =
    tracking?.target === "destination" ? "destination" : "pickup";

  function fitMap() {
    const points = stops.map(
      (stop) => [stop.location!.lat, stop.location!.lng] as L.LatLngTuple,
    );
    const bounds = L.latLngBounds(points);
    if (route) bounds.extend(L.latLngBounds(route.coordinates.map(roadLatLng)));
    if (captainPosition) bounds.extend(roadLatLng(captainPosition));
    if (bounds.isValid()) map.current?.fitBounds(bounds, fitOptions);
  }
  useEffect(() => {
    if (!element.current || !stops.length) return;
    setUnavailable(false);
    const instance = L.map(element.current, {
      scrollWheelZoom: false,
      zoomControl: false,
    });
    map.current = instance;
    addCampusBasemap(instance, () => setUnavailable(true));
    const points = stops.map(
      (stop) => [stop.location!.lat, stop.location!.lng] as L.LatLngTuple,
    );
    plannedLayer.current = L.layerGroup().addTo(instance);
    approachLayer.current = L.layerGroup().addTo(instance);
    stops.forEach((stop, index) => {
      const done = run.pickedUp.includes(stop.seatId || "");
      const iconType = done
        ? "collected"
        : stop.kind === "dropoff"
          ? "destination"
          : "pickup";
      const symbol = done ? "✓" : stop.kind === "dropoff" ? "◆" : index + 1;
      const marker = L.divIcon({
        className: "ride-map-marker",
        html: `<span class="${iconType}">${symbol}</span>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });
      const text = document.createElement("span");
      text.textContent = stop.label;
      L.marker(points[index], {
        icon: marker,
        title: stop.label,
        alt: stop.label,
      })
        .addTo(instance)
        .bindTooltip(text, {
          direction: "top",
          offset: [0, -16],
          className: "campus-map-tooltip",
        });
    });
    instance.fitBounds(L.latLngBounds(points), fitOptions);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      instance.remove();
      map.current = null;
      captainMarker.current = null;
    };
    // State polling may replace the run object; only rebuild when visible points change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey]);
  useEffect(() => {
    const layer = plannedLayer.current?.clearLayers();
    if (!route || !layer) return;
    const line = route.coordinates.map(roadLatLng);
    L.polyline(line, { color: "#fff", weight: 8, interactive: false }).addTo(
      layer,
    );
    L.polyline(line, { color: "#60369a", weight: 5, interactive: false }).addTo(
      layer,
    );
    fitMap();
  }, [route, pointsKey]);

  useEffect(() => {
    const instance = map.current;
    const layer = approachLayer.current?.clearLayers();
    if (!instance || !layer) return;
    if (!captainPosition) {
      captainMarker.current?.remove();
      captainMarker.current = null;
      return;
    }
    const point = roadLatLng(captainPosition);
    if (tracking.approach?.length) {
      const line = tracking.approach.map(roadLatLng);
      L.polyline(line, { color: "white", weight: 8, interactive: false }).addTo(
        layer,
      );
      L.polyline(line, {
        color: "#24786c",
        weight: 5,
        interactive: false,
      }).addTo(layer);
    }
    if (captainMarker.current) {
      captainMarker.current.setLatLng(point);
    } else {
      captainMarker.current = L.marker(point, {
        icon: captainIcon(),
        title: tracking.simulated
          ? "Simulated captain"
          : "Captain’s last GPS position",
        zIndexOffset: 500,
      }).addTo(instance);
      fitMap();
    }
  }, [tracking, pointsKey]);
  return (
    <div className="journey-map-shell campus-cartography">
      {stops.length ? (
        <>
          <div
            ref={element}
            className="journey-map"
            role="region"
            aria-label="Journey meeting points map"
          />
          <div className="map-label">
            <MapPin size={18} />
            <div>
              <b>Campus Map</b>
              <small>
                {captainPosition
                  ? tracking.simulated
                    ? "Demo location"
                    : "Captain GPS"
                  : "Amman, Jordan"}
              </small>
            </div>
          </div>
          <div className="map-compass" aria-label="North is up">
            <Compass size={17} />
            <span>N</span>
          </div>
          <div className="map-control-stack" aria-label="Map controls">
            <button aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>
              <Plus size={18} />
            </button>
            <button
              aria-label="Zoom out"
              onClick={() => map.current?.zoomOut()}
            >
              <Minus size={18} />
            </button>
            <button aria-label="Show full journey" onClick={fitMap}>
              <Maximize2 size={16} />
            </button>
            {captainPosition && (
              <button
                aria-label="Center on captain"
                onClick={() => map.current?.panTo(roadLatLng(captainPosition))}
              >
                <LocateFixed size={17} />
              </button>
            )}
          </div>
          {captainPosition && (
            <div className="map-captain-eta" aria-live="polite">
              <CarFront size={20} />
              <div>
                <b>
                  {remaining == null
                    ? "ETA unavailable"
                    : remaining <= 45
                      ? `Arriving at ${nextTarget}`
                      : `${Math.ceil(remaining / 60)} min to ${nextTarget}`}
                </b>
                <small>
                  {tracking.simulated
                    ? "Simulated captain"
                    : `GPS updated ${time(new Date(tracking.capturedAt! * 1000).toISOString())}`}
                </small>
              </div>
            </div>
          )}
          <div className="map-legend">
            <span>
              <i />
              Pickup
            </span>
            <span>
              <i />
              Destination
            </span>
            {captainPosition && (
              <span className="captain-legend">
                <i />
                Captain
              </span>
            )}
          </div>
        </>
      ) : (
        <div className="map-unavailable">
          <MapPin size={28} />
          <b>Your meeting points</b>
          <p>Map pins will appear when the route has confirmed coordinates.</p>
        </div>
      )}
      <div className="map-disclaimer">
        <span>
          {unavailable
            ? "Street tiles unavailable."
            : route === undefined
              ? "Loading road directions…"
              : route
                ? "Road directions · ETA excludes traffic and stop wait times."
                : "Road directions unavailable."}
        </span>
        {route && (
          <a
            href="https://www.openstreetmap.org/fixthemap"
            target="_blank"
            rel="noreferrer"
          >
            Fix map
          </a>
        )}
        {previewAvailable && (
          <button type="button" onClick={toggleDemo}>
            {demoActive ? "Stop demo" : "Preview captain"}
          </button>
        )}
      </div>
    </div>
  );
}

export function TripEndpoints({
  run,
  seat,
}: {
  run: VehicleRun;
  seat?: SeatBooking;
}) {
  const pickup = pickupStop(run, seat);
  const dropoff = run.stops.findLast((stop) => stop.kind === "dropoff");
  if (!pickup || !dropoff) return null;
  return (
    <div className="trip-endpoints">
      <div>
        <MapPin size={17} />
        <span>
          <small>Pickup</small>
          <b>{pickup.label}</b>
        </span>
        <time>{time(pickup.at)}</time>
      </div>
      <div>
        <Navigation size={17} />
        <span>
          <small>Destination</small>
          <b>{dropoff.label}</b>
        </span>
        <time>{time(dropoff.at)}</time>
      </div>
    </div>
  );
}

export function JourneyOverview({
  run,
  captain = false,
  action,
}: {
  run: VehicleRun;
  captain?: boolean;
  action?: string;
}) {
  const state = useCampus();
  const seat = run.seats.find((item) => item.mine);
  const driver = state.drivers.find((item) => item.id === run.driverId);
  const stage = rideStage(run, captain ? undefined : seat);
  if (captain && run.status === "offered") {
    stage.title = "A new route is waiting";
    stage.detail = "Review the stops and agreed earnings before accepting.";
  }
  if (captain && run.status === "accepted" && !run.arrivedAt) {
    stage.title = "Route accepted";
    stage.detail =
      "Review passenger readiness before heading to the first pickup.";
  }
  const stops = visibleStops(run);
  const pickup = pickupStop(run, captain ? undefined : seat);
  const destination = stops.at(-1);
  return (
    <section
      className="journey-overview"
      aria-label={captain ? "Next assigned route" : "Your next journey"}
    >
      <div className="journey-overview-heading">
        <div>
          <span className="eyebrow">
            {captain ? "NEXT ASSIGNMENT" : "NEXT RIDE"}
          </span>
          <h2>{stage.title}</h2>
          <p>{stage.detail}</p>
        </div>
        <span className="journey-mode">
          {run.mode === "SHARED" ? <Users size={17} /> : <CarFront size={17} />}
          {run.mode === "SHARED" ? "Shared" : "Private"}
        </span>
      </div>
      <div className="journey-overview-grid">
        <JourneyMap run={run} />
        <div className="journey-route-summary">
          <div className="journey-time">
            <CalendarDays size={17} />
            <b>{date(run.starts)}</b>
            <span>{time(seat?.pickup || run.starts)} · Amman</span>
          </div>
          <div className="route-location">
            <span className="location-dot" />
            <div>
              <small>Pickup point</small>
              <b>{pickup?.label || "Awaiting pickup details"}</b>
            </div>
          </div>
          <div className="route-location">
            <span className="location-dot destination" />
            <div>
              <small>
                {run.direction === "Outbound"
                  ? "Your campus"
                  : "Your destination"}
              </small>
              <b>{destination?.label || "Awaiting destination"}</b>
            </div>
          </div>
          <div className="captain-identity">
            <span className="captain-avatar">
              <CarFront size={24} />
            </span>
            <div>
              <b>{driver?.name || "Captain being assigned"}</b>
              <span>
                {driver
                  ? `${driver.plate} · ${driver.capacity} seats`
                  : "Operations is reviewing your ride"}
              </span>
              <small>
                {run.driverAccepted
                  ? "Captain accepted"
                  : "Awaiting captain acceptance"}
              </small>
            </div>
            {run.driverAccepted && <ShieldCheck size={20} />}
          </div>
          <div className="arrival-estimate">
            <Clock3 size={16} />
            Scheduled arrival <b>{time(run.ends)}</b>
          </div>
          {captain && <CaptainLocationSharing run={run} now={state.now} />}
          {action && (
            <a className="primary wide journey-action" href={action}>
              Review ride <ArrowRight size={18} />
            </a>
          )}
          {pickup?.location && (
            <a
              className="secondary wide"
              href={`https://www.google.com/maps/search/?api=1&query=${pickup.location.lat},${pickup.location.lng}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Navigation size={16} />
              Open pickup in Maps
            </a>
          )}
        </div>
      </div>
      {stage.step >= 0 && (
        <ol className="journey-progress" aria-label="Journey progress">
          {[
            "Offer",
            captain ? "Accepted" : "Reserved",
            "At pickup",
            "Boarding",
            "Arrived",
          ].map((label, index) => (
            <li
              key={label}
              data-complete={index < stage.step}
              aria-current={index === stage.step ? "step" : undefined}
            >
              <span>
                {index < stage.step ? <Check size={14} /> : index + 1}
              </span>
              <b>{label}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
export function CampusServices() {
  return (
    <section className="campus-services" aria-label="Campus services">
      {[
        {
          href: "/student/plan",
          icon: CalendarDays,
          label: "Plan your week",
          detail: "A commute around your classes",
          color: "pink",
        },
        {
          href: "/student/trips#returns",
          icon: Home,
          label: "Head back home",
          detail: "Your return, on your schedule",
          color: "blue",
        },
        {
          href: "/student/trips#campus-ai",
          icon: Sparkles,
          label: "Find your best fit",
          detail: "Compare cost and waiting time",
          color: "purple",
        },
        {
          href: "/student/notifications",
          icon: Bell,
          label: "Stay ride-ready",
          detail: "Your updates and confirmations",
          color: "green",
        },
      ].map(({ href, icon: Icon, label, detail, color }) => (
        <Link key={href} href={href} className={`campus-service ${color}`}>
          <span>
            <Icon size={23} />
          </span>
          <b>{label}</b>
          <small>{detail}</small>
          <ArrowRight className="service-arrow" size={16} />
        </Link>
      ))}
    </section>
  );
}
export function RideStart() {
  return (
    <section className="ride-start">
      <div>
        <span className="eyebrow">AL-AHLIYYA AMMAN UNIVERSITY</span>
        <h2>Where does your day take you?</h2>
        <p>One campus. Your choice of commute.</p>
        <Link className="destination-search" href="/student/plan">
          <MapPin size={20} />
          <span>Choose your pickup point</span>
          <GraduationCap size={20} />
        </Link>
      </div>
      <div className="ride-start-choices">
        <Link href="/student/plan?mode=SHARED">
          <Users size={28} />
          <b>Campus Shared</b>
          <span>2–4 students · Campus coins</span>
        </Link>
        <Link href="/student/plan?mode=PRIVATE">
          <CarFront size={28} />
          <b>Campus Private</b>
          <span>Your own car · JOD outbound</span>
        </Link>
      </div>
    </section>
  );
}
