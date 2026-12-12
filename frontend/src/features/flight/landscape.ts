import * as THREE from "three";

// All distances use the same east/up/south metres as the aircraft. The valley
// floor stays at the solver's zero-elevation ground under the entire trajectory.
// The mountains and clouds are scenery only, with no flight-model inputs.
export const sunlight = new THREE.Vector3(-12, 42, 59).normalize();
const haze = "vec3(0.92, 0.933, 0.937)";

function randomSequence() {
  let seed = 37421;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Tileable value noise. Evaluated only during construction, never per frame.
function noiseField() {
  const values = Float32Array.from({ length: 65536 }, randomSequence());
  const at = (x: number, z: number, mask: number) =>
    values[(x & mask) + ((z & mask) << 8)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const mix = THREE.MathUtils.lerp;
  return (x: number, z: number, period = 256) => {
    const i = Math.floor(x),
      j = Math.floor(z),
      m = period - 1;
    const u = smooth(x - i),
      v = smooth(z - j);
    return mix(
      mix(at(i, j, m), at(i + 1, j, m), u),
      mix(at(i, j + 1, m), at(i + 1, j + 1, m), u),
      v,
    );
  };
}

function cloudTexture() {
  const size = 512;
  const noise = noiseField();
  const pixels = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let n = 0,
        a = 0.42;
      for (let f = 4; f <= 256; f *= 2) {
        n += a * noise((x * f) / size, (y * f) / size, f);
        a *= 0.6;
      }
      pixels[y * size + x] = Math.min(255, 255 * n);
    }
  }
  const map = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

function valleyTexture() {
  const random = randomSequence();
  const canvas = document.createElement("canvas");
  const size = 2048;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const crop = [
    "#84905c",
    "#75884a",
    "#c7ac73",
    "#a7a459",
    "#54714a",
    "#969558",
    "#b3a971",
    "#7b964f",
  ];
  ctx.fillStyle = "#536535";
  ctx.fillRect(0, 0, size, size);
  // Contiguous cultivated plots with uneven boundaries and alternating furrows.
  for (let y = -40; y < size + 90;) {
    const height = 24 + random() * 56;
    for (let x = -30; x < size + 90;) {
      const width = 10 + random() * 68;
      const bend = (a: number, b: number) =>
        [
          a + 60 * Math.sin(b / 234 + a / 450),
          b + 32 * Math.sin(a / 146 + b / 222),
        ] as const;
      ctx.beginPath();
      ctx.moveTo(...bend(x, y));
      ctx.lineTo(...bend(x + width, y));
      ctx.lineTo(...bend(x + width, y + height));
      ctx.lineTo(...bend(x, y + height));
      ctx.closePath();
      ctx.fillStyle = crop[Math.floor(random() * crop.length)];
      ctx.fill();
      ctx.strokeStyle = "#314e3488";
      ctx.lineWidth = random() * 2;
      ctx.stroke();
      ctx.save();
      ctx.clip();
      ctx.translate(...bend(x, y));
      ctx.rotate(random() < 0.5 ? -0.06 : 1.49);
      ctx.fillStyle = "#503e3014";
      for (let j = -110; j < 110; j += 4) ctx.fillRect(j, -115, 1.4, 230);
      ctx.restore();
      x += width;
    }
    y += height;
  }
  // Woodlots, windbreaks and the wooded edge of a meandering river.
  const trees = (x: number, y: number, n: number, spread: number) => {
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = random() > 0.5 ? "#264a35b0" : "#46633eb0";
      ctx.beginPath();
      ctx.arc(
        x + (random() - 0.5) * spread,
        y + (random() - 0.5) * spread,
        1 + random() * 5,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  };
  for (let k = 0; k < 105; k++) {
    const x = random() * size,
      y = random() * size;
    for (let j = 0; j < 18; j++)
      trees(x + Math.cos(j) * j * 3, y + Math.sin(j * 2) * j * 4, 28, 48);
  }
  const river = new Path2D();
  for (let y = -10; y < size + 12; y += 3) {
    const x =
      510 +
      Math.sin(y / 215) * 224 +
      Math.cos(y / 72) * 67 +
      Math.sin(y / 35) * 29;
    river.lineTo(x, y);
    trees(x, y, 11, 48);
  }
  ctx.strokeStyle = "#b9bd91";
  ctx.lineWidth = 19;
  ctx.stroke(river);
  ctx.strokeStyle = "#447486";
  ctx.lineWidth = 16;
  ctx.stroke(river);
  // Sparse villages follow roads. One texel corresponds to about five metres.
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    const y = i * 310;
    const offset = (x: number) => y + 40 * Math.sin(x / 360 + i) + x * 0.09;
    for (let x = 0; x <= size; x += 16) ctx.lineTo(x, offset(x));
    ctx.strokeStyle = "#e6d4ad";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    for (let j = 0; j < 6; j++) {
      const village = random() * size;
      for (let k = 0; k < 95; k++) {
        const x = village + (random() - 0.5) * 110;
        ctx.fillStyle = random() < 0.5 ? "#d3c8a9" : "#875339";
        ctx.fillRect(x, offset(x) + (random() - 0.5) * random() * 98, 3, 2);
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
  return map;
}

export function terrainGeometry(clearRadius: number) {
  const noise = noiseField();
  const mesh = new THREE.PlaneGeometry(90000, 90000, 240, 240);
  mesh.rotateX(-Math.PI / 2);
  const p = mesh.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i);
    const d = Math.hypot(x, z);
    const hills = THREE.MathUtils.smoothstep(
      d,
      clearRadius + 2000,
      clearRadius + 15700,
    );
    let elevation = 0;
    for (let scale = 8800; scale >= 550; scale /= 2) {
      const ridge = 1 - Math.abs(2 * noise(x / scale + 2, z / scale - 5) - 1);
      elevation += scale * 0.175 * ridge * ridge;
    }
    p.setY(i, hills * (290 + elevation));
  }
  mesh.computeVertexNormals();
  return mesh;
}

/** Procedural daylight in display colours. The same fixed cloud field is sampled
 * along sight lines and sunlight rays. Moving through it produces real parallax
 * without an independent wall clock, even when seeking backwards or exporting. */
export function createLandscape(clearRadius: number) {
  const clouds = cloudTexture();
  const fields = valleyTexture();
  const common = {
    clouds: { value: clouds },
    sun: { value: sunlight },
  };
  const weather = `
    uniform sampler2D clouds;
    uniform vec3 sun;
    const vec3 haze = ${haze};
    vec2 cloudUV(vec3 point, vec3 ray) {
      return (point.xz + (7300.0 - point.y) * ray.xz / max(0.025, ray.y)) / 23000.0;
    }
    float coverage(vec2 uv) {
      return texture2D(clouds, uv).r * 0.78 + texture2D(clouds, uv * 3.1).r * 0.22;
    }
  `;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(80000, 32, 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: common,
      vertexShader: `
        varying vec3 direction;
        void main(){
          direction = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        ${weather}
        varying vec3 direction;
        void main(){
          vec3 ray = normalize(direction);
          float height = max(0., ray.y);
          float glare = max(0.,dot(sun,ray));
          vec3 color = mix(haze, vec3(.09,.38,.69),1. - exp(-5.1*height));
          color += vec3(1.,.86,.68)*(.16*pow(glare,5.)+.8*pow(glare,180.));
          vec2 uv = cloudUV(cameraPosition,ray);
          float density = coverage(uv);
          float shade = coverage(uv + .018*sun.xz);
          vec3 vapour = mix(vec3(1.,.993,.975),vec3(.6,.72,.85),smoothstep(.51,.73,shade));
          color = mix(color,vapour,smoothstep(.545,.65,density)*smoothstep(.04,.23,height));
          gl_FragColor = vec4(color,1.);
        }`,
    }),
  );
  sky.renderOrder = -100;
  const terrain = new THREE.Mesh(
    terrainGeometry(clearRadius),
    new THREE.ShaderMaterial({
      uniforms: { ...common, fields: { value: fields } },
      vertexShader: `
        varying vec3 point;
        varying vec3 slope;
        void main() {
          point = position;
          slope = normal;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader: `
        ${weather}
        uniform sampler2D fields;
        varying vec3 point;
        varying vec3 slope;
        void main() {
          vec2 uv = point.xz / 10500.;
          float detail = texture2D(clouds,uv * 4.).r;
          float forest = texture2D(clouds,uv + .34).r;
          vec3 field = texture2D(fields,uv + .5).rgb;
          vec3 rock = mix(vec3(.145,.275,.21),vec3(.65,.58,.50),smoothstep(400.,2200.,point.y+380.*(forest-.5)));
          vec3 color = mix(field,rock,max(smoothstep(.55,.66,forest),smoothstep(10.,250.,point.y + 80.*(detail-.5))));
          vec3 facet = normalize(cross(dFdx(point),dFdy(point)));
          float direct = max(0.,dot(normalize(mix(slope,facet,.4)),sun));
          float shadow = smoothstep(.48,.64,coverage(cloudUV(point,sun)));
          color *= .41 + 1.05*direct*(1. - .60*shadow) + .68*(detail-.5);
          color *= vec3(1.05,1.,.93);
          float distanceM = distance(cameraPosition,point);
          float mist = 1. - exp(-distanceM/17200.);
          vec3 aerosol = mix(vec3(.48,.64,.82),haze,smoothstep(5600.,33000.,distanceM));
          color = mix(color, aerosol, mix(mist,1.,smoothstep(27000.,39000.,distanceM)));
          gl_FragColor = vec4(color,1.);
        }`,
    }),
  );
  return { sky, terrain, textures: [fields, clouds] };
}
