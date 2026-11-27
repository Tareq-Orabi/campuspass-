import L from "leaflet";
import type { VectorTile, VectorTileFeature } from "@mapbox/vector-tile";

const tileSize = 256;
const major = new Set(["motorway", "trunk", "primary"]);
const secondary = new Set(["secondary", "tertiary", "minor"]);

function trace(ctx: CanvasRenderingContext2D, feature: VectorTileFeature) {
  const scale = tileSize / feature.extent;
  for (const line of feature.loadGeometry()) {
    if (!line.length) continue;
    ctx.moveTo(line[0].x * scale, line[0].y * scale);
    for (const point of line.slice(1))
      ctx.lineTo(point.x * scale, point.y * scale);
    if (feature.type === 3) ctx.closePath();
  }
}

function paint(ctx: CanvasRenderingContext2D, tile: VectorTile, zoom: number) {
  ctx.fillStyle = "#eee5f6";
  ctx.fillRect(0, 0, tileSize, tileSize);
  const areaLayers = ["landcover", "landuse", "park", "water", "building"];
  for (const name of areaLayers) {
    const layer = tile.layers[name];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      if (feature.type !== 3) continue;
      const kind = String(feature.properties.class);
      const fill =
        name === "water"
          ? "#c2cde5"
          : name === "building"
            ? "#ddd2e9"
            : name === "park" ||
                ["grass", "wood", "forest", "farmland", "scrub"].includes(kind)
              ? "#dce6d2"
              : ["university", "school", "college"].includes(kind)
                ? "#dfd0f1"
                : name === "landuse"
                  ? "#e8ddef"
                  : undefined;
      if (!fill) continue;
      ctx.beginPath();
      trace(ctx, feature);
      ctx.fillStyle = fill;
      ctx.fill("evenodd");
    }
  }
  const roads = tile.layers.transportation;
  if (roads) {
    const paths: Path2D[] = [new Path2D(), new Path2D(), new Path2D()];
    // Store road paths once so the white interiors and purple casings align.
    for (let i = 0; i < roads.length; i++) {
      const feature = roads.feature(i);
      const kind = String(feature.properties.class);
      if (
        feature.type !== 2 ||
        ["rail", "transit", "ferry", "aerialway"].includes(kind)
      )
        continue;
      const tier = major.has(kind) ? 2 : secondary.has(kind) ? 1 : 0;
      if (tier === 0 && zoom < 13) continue;
      const scale = tileSize / feature.extent;
      for (const line of feature.loadGeometry()) {
        if (!line.length) continue;
        paths[tier].moveTo(line[0].x * scale, line[0].y * scale);
        for (const point of line.slice(1))
          paths[tier].lineTo(point.x * scale, point.y * scale);
      }
    }
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    paths.forEach((path, tier) => {
      ctx.lineWidth = [1.8, 3.1, 5.2][tier];
      ctx.strokeStyle = ["#d5c9e3", "#c3afd8", "#b79bce"][tier];
      ctx.stroke(path);
      ctx.lineWidth = [1.05, 2, 3.6][tier];
      ctx.strokeStyle = ["#faf6ff", "#fffaff", "#fef0d1"][tier];
      ctx.stroke(path);
    });
  }
  const places = tile.layers.place;
  if (!places) return;
  const drawn: { x: number; y: number }[] = [];
  for (let i = 0; i < places.length; i++) {
    const feature = places.feature(i);
    const { class: kind, name, name_en, name_int } = feature.properties;
    const label = String(name_en || name_int || name || "");
    if (
      !label ||
      ![
        "city",
        "town",
        "village",
        "suburb",
        "neighbourhood",
        "quarter",
      ].includes(String(kind))
    )
      continue;
    if (zoom < 13 && ["neighbourhood", "quarter"].includes(String(kind)))
      continue;
    const point = feature.loadGeometry()[0]?.[0];
    if (!point) continue;
    const x = (point.x * tileSize) / feature.extent;
    const y = (point.y * tileSize) / feature.extent;
    if (
      x < 0 ||
      x >= tileSize ||
      y < 0 ||
      y >= tileSize ||
      drawn.some((p) => Math.abs(p.x - x) < 65 && Math.abs(p.y - y) < 18)
    )
      continue;
    ctx.font = kind === "city" ? "750 13px system-ui" : "650 10px system-ui";
    ctx.textAlign = "center";
    const inset = ctx.measureText(label).width / 2 + 2;
    if (x < inset || x > tileSize - inset || y < 13 || y > tileSize - 3)
      continue;
    drawn.push({ x, y });
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = "#f6effb";
    ctx.fillStyle = "#59486e";
    ctx.strokeText(label, x, y);
    ctx.fillText(label, x, y);
  }
}

class CampusTiles extends L.GridLayer {
  private readonly pending = new WeakMap<HTMLElement, AbortController>();

  constructor() {
    super({
      maxNativeZoom: 14,
      maxZoom: 19,
      noWrap: true,
      updateWhenIdle: true,
      attribution:
        '<a href="https://openfreemap.org">OpenFreeMap</a> · © <a href="https://openmaptiles.org">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    });
    this.on("tileunload", ({ tile }: L.TileEvent) =>
      this.pending.get(tile)?.abort(),
    );
  }

  protected createTile(coords: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement("canvas");
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = tileSize * ratio;
    const ctx = canvas.getContext("2d");
    const controller = new AbortController();
    this.pending.set(canvas, controller);
    const url = `https://tiles.openfreemap.org/planet/latest/${coords.z}/${coords.x}/${coords.y}.pbf`;
    Promise.all([
      fetch(url, {
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10000),
        ]),
      }),
      import("@mapbox/vector-tile"),
      import("pbf"),
    ])
      .then(async ([response, { VectorTile }, { default: Pbf }]) => {
        if (!response.ok) throw new Error("Map tile unavailable");
        if (!ctx) throw new Error("Map canvas unavailable");
        ctx.scale(ratio, ratio);
        paint(
          ctx,
          new VectorTile(new Pbf(await response.arrayBuffer())),
          coords.z,
        );
        done(undefined, canvas);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) done(error, canvas);
      });
    return canvas;
  }
}

export function addCampusBasemap(map: L.Map, onTileError: () => void) {
  new CampusTiles().on("tileerror", onTileError).addTo(map);
}
