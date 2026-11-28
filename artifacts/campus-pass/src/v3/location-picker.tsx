import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addCampusBasemap } from "./campus-basemap";
import { LocateFixed, Search, MapPin } from "lucide-react";
import { searchPlaces } from "./adapter";
import { useCampusLocation } from "./account";
import { validatePlace, type Place } from "./domain";
const icon = L.divIcon({
  className: "campus-map-pin",
  html: "<span></span>",
  iconSize: [24, 24],
  iconAnchor: [12, 24],
});
export function LocationPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: Place;
  onChange: (place: Place) => void;
}) {
  const campus = useCampusLocation();
  const element = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    marker = useRef<L.Marker | null>(null);
  const change = useRef(onChange),
    current = useRef(value);
  change.current = onChange;
  current.current = value;
  const [query, setQuery] = useState(""),
    [results, setResults] = useState<Place[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const searchVersion = useRef(0);
  const [lat, setLat] = useState(value?.lat.toString() || ""),
    [lng, setLng] = useState(value?.lng.toString() || "");
  function select(place: Place) {
    try {
      validatePlace(place);
      searchVersion.current += 1;
      onChange(place);
      setLat(place.lat.toFixed(6));
      setLng(place.lng.toFixed(6));
      setError("");
      setResults([]);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const selectRef = useRef(select);
  selectRef.current = select;
  useEffect(() => {
    if (!element.current) return;
    const m = L.map(element.current, { scrollWheelZoom: false }).setView(
      current.current
        ? [current.current.lat, current.current.lng]
        : [campus.lat, campus.lng],
      12,
    );
    map.current = m;
    addCampusBasemap(m, () =>
      setError(
        "The street map is unavailable. You can still search or enter coordinates.",
      ),
    );
    L.circleMarker([campus.lat, campus.lng], { radius: 7, color: "#6b376b", fillOpacity: 1 })
      .addTo(m)
      .bindTooltip(campus.label);
    m.on("click", (e: L.LeafletMouseEvent) =>
      selectRef.current({
        label: current.current?.label || "My meeting point",
        lat: e.latlng.lat,
        lng: e.latlng.lng,
      }),
    );
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      m.remove();
      map.current = null;
      marker.current = null;
    };
  }, [campus]);
  useEffect(() => {
    if (!map.current || !value) return;
    if (!marker.current) {
      marker.current = L.marker([value.lat, value.lng], {
        icon,
        draggable: true,
        title: "Selected meeting point",
        alt: "Selected meeting point",
      }).addTo(map.current);
      marker.current.on("dragend", () => {
        const p = marker.current!.getLatLng();
        selectRef.current({
          label: current.current?.label || "My meeting point",
          lat: p.lat,
          lng: p.lng,
        });
      });
    } else marker.current.setLatLng([value.lat, value.lng]);
    map.current.panTo([value.lat, value.lng], { animate: false });
    setLat(value.lat.toFixed(6));
    setLng(value.lng.toFixed(6));
  }, [campus, value]);
  async function search() {
    if (query.trim().length < 3) {
      setError("Enter at least three characters.");
      return;
    }
    const version = ++searchVersion.current;
    setBusy(true);
    setError("");
    try {
      const list = await searchPlaces(query);
      if (version !== searchVersion.current) return;
      setResults(list);
      if (!list.length)
        setError("No matching place. Try a nearby landmark or place a pin.");
    } catch (e) {
      if (version === searchVersion.current) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="location-picker" aria-label={label}>
      <h3>
        <MapPin size={19} />
        {label}
      </h3>
      <div className="location-search">
        <input
          aria-label={`Search ${label}`}
          placeholder="Search an address or landmark"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            searchVersion.current += 1;
            setResults([]);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void search();
            }
          }}
        />
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={search}
        >
          <Search size={16} />
          {busy ? "Searching…" : "Search"}
        </button>
      </div>
      {results.length > 0 && (
        <ul className="place-results">
          {results.map((p, i) => (
            <li key={i}>
              <button onClick={() => select(p)}>{p.label}</button>
            </li>
          ))}
        </ul>
      )}
      <div
        ref={element}
        className="location-map"
        role="region"
        aria-label={`${label} map. Click to place a pin, or use the coordinates below.`}
      />
      <div className="location-help">
        <span>
          {value
            ? "Pin selected · drag to adjust"
            : "Tap the map to choose a meeting point"}
        </span>
        <button
          className="text-button"
          disabled={busy}
          onClick={() => {
            if (!navigator.geolocation) {
              setError(
                "Location access is unavailable. Search for a place or choose a pin.",
              );
              return;
            }
            setBusy(true);
            navigator.geolocation.getCurrentPosition(
              (p) => {
                select({
                  label: "My location",
                  lat: p.coords.latitude,
                  lng: p.coords.longitude,
                });
                setBusy(false);
              },
              () => {
                setError(
                  "Location access unavailable. Choose a pin on the map.",
                );
                setBusy(false);
              },
              { timeout: 10000 },
            );
          }}
        >
          <LocateFixed size={16} />
          Use my location
        </button>
      </div>
      {value && (
        <label className="field">
          Meeting point name
          <input
            value={value.label}
            maxLength={180}
            onChange={(e) => onChange({ ...value, label: e.target.value })}
            placeholder="Building, entrance or landmark"
          />
        </label>
      )}
      <details className="coordinate-input">
        <summary>Set exact coordinates</summary>
        <div className="form-grid">
          <label className="field">
            Latitude
            <input
              inputMode="decimal"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
            />
          </label>
          <label className="field">
            Longitude
            <input
              inputMode="decimal"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
            />
          </label>
        </div>
        <button
          className="secondary"
          onClick={() =>
            select({
              label: value?.label || "My meeting point",
              lat: Number(lat),
              lng: Number(lng),
            })
          }
        >
          Set location
        </button>
      </details>
      {error && (
        <p role="alert" className="feedback error">
          {error}
        </p>
      )}
    </section>
  );
}
