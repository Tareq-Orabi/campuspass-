import { LIVE } from "./account";
import { useId } from "react";
import { money, tierFare, time, liveSeats, type VehicleRun } from "./domain";

export function CarArt({ shared = false }: { shared?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 500 230"
      className="car-art"
      role="img"
      aria-label={shared ? "Campus Shared car" : "Campus Private car"}
    >
      <defs>
        <linearGradient id={id} x2="0.3" y2="1">
          <stop stopColor={shared ? "#ac81d2" : "#81639f"} />
          <stop offset=".5" stopColor={shared ? "#744392" : "#472c62"} />
          <stop offset="1" stopColor="#2c1c3d" />
        </linearGradient>
      </defs>
      <ellipse
        cx="250"
        cy="198"
        rx="207"
        ry="15"
        fill="#42295e"
        opacity=".12"
      />
      <path
        d="M49 133 99 119 148 72Q163 60 193 60h94q22 0 43 18l48 42 51 10q22 6 24 24l-4 30H48q-11-3-11-18v-13q0-13 12-20Z"
        fill={`url(#${id})`}
      />
      <path d="m119 119 40-39q9-8 28-8h100q11 1 23 11l39 36Z" fill="#d8dfe7" />
      <path
        d="m125 115 40-36h28v36Zm79-36h76q14 0 25 10l29 26H204Z"
        fill="#b6adcc"
      />
      <path
        d="m204 79 66 36h64l-29-26q-11-10-25-10Z"
        fill="#eeeaf5"
        opacity=".55"
      />
      <path
        d="M112 126h245M201 123v51M335 123l11 42M105 133l-5 37"
        fill="none"
        stroke="#b19cc2"
        strokeWidth="1.5"
        opacity=".6"
      />
      <path d="m58 140 32-6-8 14H52Zm339-6 39 7 5 10-38-3Z" fill="#f5e6bf" />
      <path
        d="M49 166h30m294 0h65M166 180h151"
        stroke="#c6b9d5"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M171 133h14m104 0h14"
        stroke="#d9c9e4"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="m342 113 19 1 5 8-25 2Z" fill="#4b315f" />
      {[122, 360].map((x) => (
        <g key={x}>
          <circle cx={x} cy="178" r="33" fill="#211d28" />
          <circle cx={x} cy="178" r="22" fill="#948d9f" />
          <circle cx={x} cy="178" r="16" fill="#3d354b" />
          {[0, 60, 120].map((a) => (
            <path
              key={a}
              d={`M${x - 17} 178h34`}
              stroke="#bdb5c9"
              strokeWidth="5"
              transform={`rotate(${a} ${x} 178)`}
            />
          ))}
          <circle cx={x} cy="178" r="6" fill="#d7d0de" />
        </g>
      ))}
      <text
        x="245"
        y="157"
        textAnchor="middle"
        fill="#fff"
        fontSize="17"
        fontWeight="750"
        fontFamily="Manrope, sans-serif"
      >
        campus<tspan fontWeight="400">pass</tspan>
      </text>
    </svg>
  );
}

export function MobilityMap({
  privateMode = false,
  compact = false,
  area = "Khalda",
}: {
  privateMode?: boolean;
  compact?: boolean;
  area?: string;
}) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      className={`mobility-map ${compact ? "compact" : ""}`}
      viewBox="0 0 640 480"
      role="img"
      aria-label={`Schematic campus route through ${area}. Illustrative, not a navigation map.`}
    >
      <defs>
        <pattern
          id={`${id}-grid`}
          width="32"
          height="32"
          patternUnits="userSpaceOnUse"
        >
          <path d="M32 0H0v32" stroke="#e3dce9" fill="none" strokeWidth=".7" />
        </pattern>
        <filter id={`${id}-shadow`}>
          <feDropShadow
            dy="4"
            stdDeviation="5"
            floodColor="#4d2b6a"
            floodOpacity=".15"
          />
        </filter>
      </defs>
      <rect width="640" height="480" fill="#f0edf4" />
      <rect width="640" height="480" fill={`url(#${id}-grid)`} />
      <g fill="#e6e0ec" stroke="#dcd4e5" strokeWidth="1.5">
        <rect x="25" y="18" width="118" height="84" rx="15" />
        <rect x="170" y="18" width="111" height="84" rx="15" />
        <rect x="307" y="18" width="90" height="142" rx="15" />
        <rect x="425" y="18" width="189" height="64" rx="15" />
        <rect x="20" y="137" width="115" height="95" rx="15" />
        <rect x="166" y="137" width="110" height="95" rx="15" />
        <rect x="30" y="264" width="106" height="106" rx="15" />
        <rect x="166" y="264" width="111" height="106" rx="15" />
        <rect x="308" y="198" width="89" height="172" rx="15" />
        <rect x="432" y="281" width="185" height="89" rx="15" />
        <rect x="23" y="404" width="255" height="55" rx="15" />
        <rect x="310" y="404" width="304" height="55" rx="15" />
      </g>
      <g stroke="white" fill="none" strokeWidth="19" strokeLinejoin="round">
        <path d="M-20 118H288q21 0 21 21v34q0 10 20 10h330M150-20v500M293-20v500M414-20v500M0 248h640M0 386h640" />
      </g>
      <g fill="#d7e3d9">
        <rect x="34" y="152" width="85" height="63" rx="16" />
        <rect x="447" y="294" width="152" height="62" rx="17" />
      </g>
      <g fill="#abc8b5" stroke="#c7dbce" strokeWidth="6">
        {[
          [48, 169],
          [101, 194],
          [466, 312],
          [581, 339],
          [557, 306],
          [55, 354],
          [346, 43],
          [591, 54],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="10" />
        ))}
      </g>
      <path
        d={
          privateMode
            ? "M150 334V270Q150 248 174 248H390q24 0 24-24v-84h62"
            : "M150 334V270Q150 248 174 248H267q26 0 26-26v-82q0-22 23-22h75q23 0 23 22v43h62"
        }
        stroke="#e4cee7"
        strokeWidth="15"
        fill="none"
        strokeLinecap="round"
      />
      <path
        className="map-route"
        d={
          privateMode
            ? "M150 334V270Q150 248 174 248H390q24 0 24-24v-84h62"
            : "M150 334V270Q150 248 174 248H267q26 0 26-26v-82q0-22 23-22h75q23 0 23 22v43h62"
        }
        stroke={privateMode ? "#66308c" : "#ad3183"}
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
      {!privateMode && (
        <g fill="white" stroke="#ad3183" strokeWidth="3">
          <circle cx="246" cy="248" r="8" />
          <circle cx="293" cy="173" r="8" />
          <circle cx="369" cy="118" r="8" />
        </g>
      )}
      <g filter={`url(#${id}-shadow)`}>
        <circle cx="150" cy="334" r="17" fill="white" />
        <circle cx="150" cy="334" r="7" fill="#ad3183" />
        <rect x="446" y="110" width="151" height="140" rx="20" fill="#fbf9fd" />
        <path
          d="m475 164 46-24 46 24"
          fill="#bfa1d4"
          stroke="#70428e"
          strokeWidth="3"
        />
        <path d="M480 170h83v42h-83Z" fill="#e3d6ed" />
        {[489, 514, 539].map((x) => (
          <rect
            key={x}
            x={x}
            y="175"
            width="13"
            height="32"
            rx="2"
            fill="#9874b1"
          />
        ))}
        <path
          d="M475 215h93"
          stroke="#70428e"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <text
          x="521"
          y="233"
          textAnchor="middle"
          fontFamily="Inter,sans-serif"
          fontSize="9"
          letterSpacing="1.5"
          fill="#58386e"
        >
          AAU CAMPUS
        </text>
      </g>
      <g
        fill="#8e8198"
        fontFamily="Inter,sans-serif"
        fontSize="10"
        letterSpacing="2"
      >
        <text x="40" y="82">
          {area.toUpperCase()}
        </text>
        <text x="444" y="432">
          CAMPUS DISTRICT
        </text>
        <text x="41" y="199" fontSize="8" letterSpacing="1">
          GREEN SPACE
        </text>
      </g>
      <g
        transform="translate(146 278) rotate(-90)"
        filter={`url(#${id}-shadow)`}
      >
        <rect x="-24" y="-12" width="48" height="24" rx="10" fill="#57277a" />
        <rect x="-9" y="-9" width="22" height="18" rx="5" fill="#c5b0d5" />
        <path d="M-4-9v18m13-18v18" stroke="#633a80" strokeWidth="3" />
        <path d="M20-6v12M-20-6v12" stroke="#efe3c9" strokeWidth="2" />
      </g>
    </svg>
  );
}

export function Illustration({
  kind = "hero",
  className = "",
}: {
  kind?: "hero" | "private" | "shared" | "balance" | "matching" | "protection";
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  if (["hero", "matching"].includes(kind))
    return (
      <div className={`illustration ${className}`}>
        <MobilityMap />
      </div>
    );
  if (["private", "shared"].includes(kind))
    return (
      <div className={`illustration ${className}`}>
        <CarArt shared={kind === "shared"} />
      </div>
    );
  return (
    <svg
      className={`illustration wallet-art ${className}`}
      viewBox="0 0 540 360"
      role="img"
      aria-label="Campus Balance card and protected ride credit"
    >
      <defs>
        <linearGradient id={id} x2="1" y2="1">
          <stop stopColor="#78469a" />
          <stop offset="1" stopColor="#321846" />
        </linearGradient>
        <filter id={`${id}-s`}>
          <feDropShadow
            dy="16"
            stdDeviation="18"
            floodColor="#3c1f52"
            floodOpacity=".18"
          />
        </filter>
      </defs>
      <circle cx="265" cy="180" r="151" fill="#ede5f3" />
      <circle
        cx="265"
        cy="180"
        r="119"
        stroke="#d9c9e4"
        fill="none"
        strokeDasharray="4 6"
      />
      <g transform="rotate(-10 260 175)" filter={`url(#${id}-s)`}>
        <rect
          x="88"
          y="63"
          width="343"
          height="217"
          rx="24"
          fill={`url(#${id})`}
        />
        <path
          d="M306 63q-74 122 123 188M357 63q-74 86 74 137"
          fill="none"
          stroke="#ba84d4"
          strokeOpacity=".25"
          strokeWidth="26"
        />
        <text
          x="116"
          y="111"
          fontFamily="Manrope, sans-serif"
          fontSize="21"
          fill="white"
          fontWeight="700"
        >
          campus<tspan fontWeight="400">pass</tspan>
        </text>
        <text
          x="116"
          y="163"
          fontFamily="Inter,sans-serif"
          fontSize="11"
          fill="#e2cce9"
          letterSpacing="2"
        >
          CAMPUS BALANCE
        </text>
        <text
          x="116"
          y="207"
          fontFamily="Manrope,sans-serif"
          fontSize="38"
          fontWeight="600"
          fill="white"
        >
          17.800<tspan fontSize="15"> coins</tspan>
        </text>
        <text
          x="116"
          y="250"
          fontFamily="Inter,sans-serif"
          fontSize="11"
          fill="#eadcf2"
        >
          LINA A. DEMO CREDIT
        </text>
      </g>
      <g transform="translate(370 247)" filter={`url(#${id}-s)`}>
        <circle r="47" fill="#fff" />
        <path
          d="M0-26 23-16v20Q19 24 0 31-19 24-23 4v-20Z"
          fill="#eee6f4"
          stroke="#7f519b"
          strokeWidth="2"
        />
        <path
          d="m-10 1 7 8L12-9"
          stroke="#6d3b8c"
          strokeWidth="4"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
export function Seats({
  count,
  onChange,
  illustrative = false,
}: {
  count: number;
  onChange?: (n: number) => void;
  illustrative?: boolean;
}) {
  return (
    <div className="seat-module">
      <svg
        viewBox="0 0 142 180"
        role="img"
        aria-label={`${count} of four passenger seats occupied, plus driver`}
      >
        <path
          d="M35 4h72q25 0 25 32v111q0 29-24 29H34q-24 0-24-29V36Q10 4 35 4Z"
          fill="#f0e9f6"
          stroke="#bca4cf"
          strokeWidth="2"
        />
        <path d="M31 24h80l-8 29H39Z" fill="#d1bfdf" />
        <circle
          cx="45"
          cy="72"
          r="12"
          fill="none"
          stroke="#62596b"
          strokeWidth="3"
        />
        <path d="M34 72h22M45 72v11" stroke="#62596b" strokeWidth="2" />
        {[
          [83, 61],
          [29, 105],
          [62, 105],
          [95, 105],
        ].map(([x, y], i) => (
          <g key={i}>
            <rect
              x={x}
              y={y}
              width="23"
              height="34"
              rx="7"
              fill={i < count ? (count === 1 ? "#42116c" : "#b5006a") : "#fff"}
              stroke={i < count ? "none" : "#bca4cf"}
            />
            <path
              d={`M${x + 4} ${y + 25}h15`}
              stroke={i < count ? "#e9d9ef" : "#bca4cf"}
            />
          </g>
        ))}
      </svg>
      <div>
        <span className="eyebrow">
          {illustrative ? "Explore occupancy" : "Passenger seats"}
        </span>
        <p className="seat-title">
          {count === 1 ? "Your own space" : `${count} seats, one journey`}
        </p>
        {onChange && (
          <div className="segments" aria-label="Illustrative passenger count">
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                aria-pressed={count === n}
                onClick={() => onChange(n)}
              >
                {n}
              </button>
            ))}
          </div>
        )}
        <p className="fare">
          {money(tierFare(count))}
          <small> / student</small>
        </p>
        <p className="muted">
          {money(tierFare(count) * count)} per vehicle run
        </p>
        <p className="fine">
          {illustrative
            ? "Hypothetical tiers. A feasible accepted offer sets your fare."
            : "Driver seat is separate from four passenger seats."}
        </p>
      </div>
    </div>
  );
}
export function RouteDiagram({
  run,
  privateMode = false,
}: {
  run?: VehicleRun;
  privateMode?: boolean;
}) {
  const seats = run ? liveSeats(run).length : privateMode ? 1 : 4;
  return (
    <div className="route-diagram">
      <svg
        viewBox="0 0 500 105"
        role="img"
        aria-label="Schematic route from pickup to destination"
      >
        <path
          d="M30 70C110 70 115 28 225 28S365 70 470 70"
          fill="none"
          stroke="#dfd2e9"
          strokeWidth="7"
        />
        <path
          className="route-line"
          d="M30 70C110 70 115 28 225 28S365 70 470 70"
          fill="none"
          stroke={seats > 1 ? "#b5006a" : "#42116c"}
          strokeWidth="3"
        />
        {Array.from({ length: seats }, (_, i) => (
          <g key={i}>
            <circle
              cx={30 + i * 95}
              cy={[70, 46, 28, 43][i]}
              r="12"
              fill="white"
              stroke="#42116c"
              strokeWidth="3"
            />
            <text
              x={30 + i * 95}
              y={[74, 50, 32, 47][i]}
              textAnchor="middle"
              fontSize="11"
              fill="#42116c"
            >
              {i + 1}
            </text>
          </g>
        ))}
        <rect x="455" y="55" width="30" height="30" rx="8" fill="#42116c" />
        <path
          d="m461 65 9-5 9 5M464 68v10m6-10v10m6-10v10"
          stroke="white"
          fill="none"
          strokeWidth="2"
        />
      </svg>
      <div className="route-caption">
        <span>
          {run?.direction === "Return" ? "Campus pickup" : "Your pickup"}{" "}
          {run && time(run.starts)}
        </span>
        <span>
          {run?.direction === "Return" ? "Meeting point" : "Campus"}{" "}
          {run && time(run.ends)}
        </span>
      </div>
      <p className="fine">
        Schematic · {Math.max(0, seats - 1)} other pickups ·{" "}
        {run
          ? LIVE
            ? "Operations route estimate"
            : "Synthetic travel estimates"
          : "Illustrative route"}
      </p>
    </div>
  );
}
