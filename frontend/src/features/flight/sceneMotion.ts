import * as THREE from "three";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { nedToWorld } from "./sceneMath";
import type { FlightFrame } from "./types";

// RPM varies linearly on each sampled interval, so trapezoidal integration
// is exact for the displayed RPM. Prefix sums keep arbitrary seeks repeatable.
function turns(a: FlightFrame, b: FlightFrame) {
  return ((b.t_s - a.t_s) * (a.controls.rpm + b.controls.rpm)) / 120;
}

export function prepareMotion(frames: FlightFrame[], origin: THREE.Vector3) {
  const points = frames.map((f) => nedToWorld(f.position_m).sub(origin));
  const rotations = new Float64Array(frames.length);
  for (let i = 1; i < frames.length; i++)
    rotations[i] = rotations[i - 1] + turns(frames[i - 1], frames[i]);

  const path = new LineGeometry();
  if (points.length > 1) path.setFromPoints(points);
  path.instanceCount = 0;
  let partial = -1;
  return {
    path,
    radius: points.reduce((r, p) => Math.max(r, Math.hypot(p.x, p.z)), 0),
    seek(frame: FlightFrame, position: THREE.Vector3) {
      if (frames.length < 2) return 0;
      // Index of the segment ending at or immediately after the sample.
      let lo = 0,
        hi = frames.length - 2;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (frames[mid + 1].t_s < frame.t_s) lo = mid + 1;
        else hi = mid;
      }
      const end = path.getAttribute("instanceEnd");
      if (partial >= 0) {
        const p = points[partial + 1];
        end.setXYZ(partial, p.x, p.y, p.z);
      }
      // Clip only the active segment. Never reveal the next position, or leave
      // a gap as large as the sampling interval between the trail and aircraft.
      partial = lo;
      end.setXYZ(lo, position.x, position.y, position.z);
      end.needsUpdate = true;
      path.instanceCount = frame.t_s > frames[0].t_s ? lo + 1 : 0;
      return rotations[lo] + turns(frames[lo], frame);
    },
  };
}
