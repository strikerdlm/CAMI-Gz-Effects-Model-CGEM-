import type { FlightFrame } from "./types";
import {
  chevronCenters,
  directionalOpacity,
  indicatedAltitude,
  pitchLadder,
  pitchMarkY,
  standardRateBank,
  unusualAttitude,
} from "./instrumentMath";

type Context = CanvasRenderingContext2D;
const rad = Math.PI / 180;
const white = "#f8fcff",
  cyan = "#71edff",
  ink = "#030c17",
  yellow = "#ffeb38";
const cx = 300,
  cy = 248;

function label(
  ctx: Context,
  text: string,
  x: number,
  y: number,
  size: number,
  color = white,
  align: CanvasTextAlign = "center",
) {
  ctx.font = `600 ${size}px "IBM Plex Sans", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
function line(
  ctx: Context,
  x: number,
  y: number,
  x2: number,
  y2: number,
  color = white,
  width = 2,
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
function box(
  ctx: Context,
  x: number,
  y: number,
  w: number,
  h: number,
  color = ink,
) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#92abba";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);
}

function drawAttitude(ctx: Context, f: FlightFrame, declutter: boolean) {
  const pitch = f.pitch_deg;
  const bank = -f.roll_deg * rad;
  const opacity = directionalOpacity(pitch);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.save();
  ctx.rotate(bank);
  // Clip the *paint* well outside the screen at high pitch. The geometric
  // horizon and ladder use the same projection, even during inverted flight.
  const y = Math.min(
    950,
    Math.max(-950, pitchMarkY(pitch, 0) ?? 950 * Math.sign(pitch)),
  );
  const color = ctx.createLinearGradient(0, y - 390, 0, y + 390);
  color.addColorStop(0, "#06389a");
  color.addColorStop(0.4999, "#3496eb");
  color.addColorStop(0.5, "#a57943");
  color.addColorStop(1, "#4b3525");
  ctx.fillStyle = color;
  ctx.fillRect(-600, -600, 1200, 1200);
  line(ctx, -600, y, 600, y, white, 4);
  ctx.beginPath();
  ctx.arc(0, 0, 124, 0, 2 * Math.PI);
  ctx.clip();
  for (const mark of pitchLadder) {
    const y = pitchMarkY(pitch, mark);
    if (y === null || Math.abs(y) > 130) continue;
    if (Math.abs(mark) === 90) {
      // The zenith/nadir point stays continuous as roll and heading change
      // branch by 180°. A circle has no preferred azimuth at that point.
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(0, y, 15, 0, 2 * Math.PI);
      ctx.strokeStyle = white;
      ctx.lineWidth = 3;
      ctx.stroke();
      continue;
    }
    ctx.globalAlpha = opacity;
    const major = mark % 10 === 0;
    const half = major ? 44 : mark % 5 === 0 ? 24 : 12;
    line(ctx, -half, y, half, y, white, major ? 3 : 2);
    if (major && Math.abs(y) < 95) {
      for (const side of [-1, 1]) {
        label(ctx, String(Math.abs(mark)), side * 65, y, 20);
      }
    }
  }
  if (declutter) {
    ctx.globalAlpha = opacity;
    for (const p of chevronCenters) {
      const y = pitchMarkY(pitch, p);
      if (y === null || Math.abs(y) > 130) continue;
      const tip = Math.sign(p) * 14;
      ctx.beginPath();
      ctx.moveTo(-48, y - tip);
      ctx.lineTo(0, y + tip);
      ctx.lineTo(48, y - tip);
      ctx.lineWidth = 10;
      ctx.strokeStyle = "#502720";
      ctx.stroke();
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#ff483f";
      ctx.stroke();
    }
  }
  ctx.restore();

  // Fixed bank scale and moving sky pointer.
  ctx.save();
  ctx.globalAlpha = opacity;
  for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const a = b * rad;
    const r = 151,
      r2 = r + (b % 30 === 0 ? 19 : 10);
    line(
      ctx,
      Math.sin(a) * r,
      -Math.cos(a) * r,
      Math.sin(a) * r2,
      -Math.cos(a) * r2,
      white,
      b % 30 === 0 ? 4 : 2.5,
    );
  }

  const standard = declutter ? null : standardRateBank(f.tas_kts);
  if (standard !== null) {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * standard * rad);
      line(ctx, -8, -178, 0, -170, white, 4);
      line(ctx, 0, -170, 8, -178, white, 4);
      ctx.restore();
    }
  }
  ctx.rotate(bank);
  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.moveTo(0, -148);
  ctx.lineTo(-11, -128);
  ctx.lineTo(11, -128);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Fixed-wing pitch reference, outlined to read against the moving ladder.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 111, 0);
    ctx.lineTo(side * 54, 0);
    ctx.lineTo(side * 54, 14);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 13;
    ctx.stroke();
    ctx.strokeStyle = yellow;
    ctx.lineWidth = 7;
    ctx.stroke();
  }
  ctx.fillStyle = ink;
  ctx.fillRect(-9, -9, 18, 18);
  ctx.fillStyle = yellow;
  ctx.fillRect(-6, -6, 12, 12);
  ctx.restore();
}

// Soften the entry and exit of scrolling numerals at the tape masks and
// the fixed value window. This depends on position, never playback speed.
function tapeLabel(
  ctx: Context,
  value: number,
  x: number,
  y: number,
  size: number,
) {
  const distance = Math.abs(y - cy);
  const alpha = Math.min(1, (155 - distance) / 12, (distance - 34) / 12);
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  label(ctx, String(value), x, y, size, white, "right");
  ctx.globalAlpha = 1;
}

function drawAirData(
  ctx: Context,
  f: FlightFrame,
  pressure: number,
  declutter: boolean,
) {
  const altitude = indicatedAltitude(f.altitude_ft, pressure);
  const speedY = (speed: number) => cy - (speed - f.ias_kts) * 4;
  const altY = (alt: number) => cy - (alt - altitude) * 0.5;
  ctx.fillStyle = "#031121c7";
  ctx.fillRect(26, 54, 108, 355);
  ctx.fillRect(456, 54, 126, 355);
  label(ctx, "IAS · KT", 80, 73, 19, cyan);
  label(ctx, "ALT · FT", 507, 73, 19, cyan);

  ctx.save();
  ctx.beginPath();
  ctx.rect(26, 87, 108, 322);
  ctx.clip();
  for (
    let v = Math.floor(f.ias_kts / 10) * 10 - 40;
    v <= f.ias_kts + 41;
    v += 5
  ) {
    if (v < 0) continue;
    const y = speedY(v);
    line(ctx, v % 10 === 0 ? 106 : 115, y, 125, y);
    if (v % 20 === 0) tapeLabel(ctx, v, 98, y, 26);
  }
  // Extra 300L Information Manual §2.14.3, p. 2-12. These are fixed
  // instrument markings, distinct from the load-dependent stall speed.
  for (const [low, high, color] of [
    [60, 158, "#36ef73"],
    [158, 220, "#ffe02e"],
  ] as const) {
    ctx.fillStyle = color;
    ctx.fillRect(125, speedY(high), 9, (high - low) * 4);
  }
  line(ctx, 101, speedY(220), 134, speedY(220), "#ff3939", 6);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(456, 87, 94, 322);
  ctx.clip();
  for (
    let alt = Math.floor(altitude / 100) * 100 - 400;
    alt <= altitude + 400;
    alt += 20
  ) {
    const y = altY(alt);
    line(ctx, 456, y, alt % 100 === 0 ? 470 : 463, y);
    if (alt % 100 === 0) tapeLabel(ctx, alt, 544, y, 23);
  }
  ctx.restore();

  box(ctx, 22, cy - 27, 114, 54, f.ias_kts >= 220 ? "#c52324" : ink);
  label(ctx, String(Math.round(f.ias_kts)), 79, cy, 42);
  box(ctx, 448, cy - 27, 103, 54);
  label(ctx, String(Math.round(altitude / 10) * 10), 500, cy, 34);
  if (!declutter) {
    box(ctx, 26, 409, 108, 41);
    label(ctx, `TAS ${Math.round(f.tas_kts)}`, 80, 429, 22);
    box(ctx, 451, 409, 131, 41);
    label(ctx, pressure.toFixed(2), 517, 429, 24, cyan);
  }
  // ±6000 ft/min tape. The signed numerical value remains visible even
  // when the pointer saturates during a steep climb or descent.
  line(ctx, 554, 116, 554, 380, "#c1d4e5");
  for (let i = -6; i <= 6; i++) {
    const y = cy - i * 22;
    line(ctx, 554, y, 562, y);
    if (i % 3 === 0) label(ctx, String(Math.abs(i)), 571, y, 17);
  }
  const vy = cy - Math.max(-6, Math.min(6, f.vertical_speed_fpm / 1000)) * 22;
  const offScale = Math.abs(f.vertical_speed_fpm) > 6000;
  if (offScale) {
    const side = Math.sign(f.vertical_speed_fpm);
    const tip = vy - side * 22;
    line(ctx, 555, vy - side * 10, 568, tip, cyan, 5);
    line(ctx, 568, tip, 581, vy - side * 10, cyan, 5);
  } else {
    line(ctx, 553, vy, 582, vy, cyan, 6);
  }
}

function drawCompass(ctx: Context, f: FlightFrame) {
  ctx.save();
  ctx.translate(cx, 568);
  ctx.fillStyle = "#041220e6";
  ctx.beginPath();
  ctx.arc(0, 0, 132, 0, 2 * Math.PI);
  ctx.fill();
  ctx.strokeStyle = "#acbdcf";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const opacity = directionalOpacity(f.pitch_deg);
  // Separate fades keep the aircraft symbol out of the pitch numerals.
  if (opacity < 0.5) {
    ctx.globalAlpha = 1 - opacity * 2;
    label(ctx, "PITCH", 0, -42, 20, cyan);
    label(
      ctx,
      `${f.pitch_deg > 0 ? "+" : ""}${f.pitch_deg.toFixed(1)}°`,
      0,
      0,
      38,
    );
    label(ctx, "NEAR VERTICAL", 0, 44, 17);
  }
  if (opacity === 0) {
    ctx.restore();
    return;
  }
  ctx.globalAlpha = opacity;
  ctx.save();
  ctx.rotate(-f.heading_deg * rad);
  const cardinal = ["N", "E", "S", "W"];
  for (let deg = 0; deg < 360; deg += 5) {
    const a = deg * rad,
      inner = deg % 30 === 0 ? 109 : deg % 10 === 0 ? 115 : 120;
    line(
      ctx,
      Math.sin(a) * inner,
      -Math.cos(a) * inner,
      Math.sin(a) * 127,
      -Math.cos(a) * 127,
      white,
      deg % 30 === 0 ? 3 : 1.5,
    );
    if (deg % 30 === 0) {
      ctx.save();
      ctx.rotate(a);
      label(ctx, cardinal[deg / 90] ?? String(deg / 10), 0, -90, 23);
      ctx.restore();
    }
  }
  ctx.restore();
  if (opacity > 0.5) {
    ctx.globalAlpha = opacity * 2 - 1;
    line(ctx, 0, -29, 0, 22, white, 5);
    line(ctx, -24, -6, 24, -6, white, 5);
    line(ctx, -10, 19, 10, 19, white, 5);
    label(ctx, "TRUE", 0, 49, 18, cyan);
    ctx.globalAlpha = opacity;
  }
  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.moveTo(0, -112);
  ctx.lineTo(-10, -129);
  ctx.lineTo(10, -129);
  ctx.closePath();
  ctx.fill();
  box(ctx, -54, -169, 108, 40);
  label(
    ctx,
    `${Math.round(f.heading_deg) % 360}`.padStart(3, "0") + "°",
    0,
    -149,
    32,
  );
  ctx.restore();
}

/** TXi-inspired educational panel. All views share this frame and baro input. */
export function drawPfd(
  ctx: Context,
  width: number,
  height: number,
  f: FlightFrame,
  options: { baroHpa: number },
) {
  ctx.save();
  ctx.setTransform(width / 600, 0, 0, height / 760, 0, 0);
  ctx.fillStyle = "#0a1622";
  ctx.fillRect(0, 0, 600, 760);
  const declutter = unusualAttitude(f.pitch_deg, f.roll_deg);
  label(ctx, "EXTRA 300L", 20, 22, 21, white, "left");
  label(
    ctx,
    declutter ? "DECLUTTER" : "PFD",
    580,
    22,
    20,
    declutter ? yellow : cyan,
    "right",
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(12, 43, 576, 665);
  ctx.clip();
  drawAttitude(ctx, f, declutter);
  drawAirData(ctx, f, options.baroHpa, declutter);
  drawCompass(ctx, f);

  const vs = Math.round(f.vertical_speed_fpm / 10) * 10;
  box(ctx, 26, 477, 130, 80);
  label(ctx, "G LOAD", 91, 497, 19, cyan);
  label(ctx, `${f.gz >= 0 ? "+" : ""}${f.gz.toFixed(2)}`, 91, 533, 36);
  box(ctx, 444, 477, 138, 80);
  label(ctx, "VS · FT/MIN", 513, 497, 18, cyan);
  label(ctx, `${vs > 0 ? "+" : ""}${vs}`, 513, 533, 31);
  ctx.restore();
  label(
    ctx,
    "TXi reference  ·  Educational simulation",
    300,
    734,
    19,
    "#aec2d1",
  );
  ctx.restore();
}
