// Development preview of the Jukjeon campus model: `npm run dev`, then open /campus-preview.html.
// It mounts the same scene as the operator tour without logging in, and lets
// scripts/campus-shots.mjs capture the named views in scripts/campus-shots.json.
import shotList from '../scripts/campus-shots.json' with { type: 'json' };
import { campusHeight } from './market/campusLayout';
import { campusOverview, centralView, entranceView, mountCampusTour, tourStops, type SurveyFrame } from './market/campusTour';

type Shot = {
  name: string; label: string;
  tour?: 'overview' | 'central' | 'entrance';
  stop?: string; mode?: 'aerial' | 'ground';
  position?: SurveyFrame['position']; focus?: SurveyFrame['focus']; fov?: number;
  at?: [x: number, z: number]; yaw?: number; pitch?: number;
};

const shots = shotList.shots as Shot[];
const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
const viewport = document.querySelector<HTMLElement>('#view')!;
const readout = document.querySelector<HTMLElement>('#readout')!;
const picker = document.querySelector<HTMLSelectElement>('#shots')!;
let markReady: () => void;
const ready = new Promise<void>(resolve => { markReady = resolve; });
const tour = mountCampusTour(canvas, viewport, () => {}, () => markReady(), {
  onCamera: () => {}, onLock: () => {}, onMap: () => {}, onPause: () => {},
});

const triple = (value: string | null) => {
  const parts = value?.split(',').map(Number);
  return parts?.length === 3 && parts.every(Number.isFinite) ? parts as [number, number, number] : undefined;
};

function apply(shot: Shot) {
  if (shot.tour) tour.setView('aerial', { overview: campusOverview, central: centralView, entrance: entranceView }[shot.tour]);
  else if (shot.position && shot.focus) tour.frame({ position: shot.position, focus: shot.focus, fov: shot.fov });
  else if (shot.at) tour.walkTo(shot.at[0], shot.at[1], shot.yaw ?? 0, shot.pitch);
  else if (shot.stop) {
    const index = tourStops.findIndex(stop => stop.label === shot.stop || stop.name === shot.stop);
    if (index < 0) throw new Error(`탐방 지점 '${shot.stop}'을 찾을 수 없어요.`);
    tour.setView(shot.mode ?? 'aerial', index);
  }
  return tour.rendered();
}

function fromAddress(): Shot | undefined {
  const params = new URLSearchParams(location.search);
  const named = params.get('shot');
  if (named) return shots.find(shot => shot.name === named);
  const position = triple(params.get('position')), focus = triple(params.get('focus'));
  if (position && focus) return { name: 'address', label: '주소 시점', position, focus, fov: Number(params.get('fov')) || undefined };
  const at = params.get('at')?.split(',').map(Number);
  if (at?.length === 2) return { name: 'address', label: '주소 시점', at: [at[0], at[1]], yaw: Number(params.get('yaw')) || 0, pitch: Number(params.get('pitch')) || undefined };
  const stop = params.get('stop');
  if (stop) return { name: 'address', label: stop, stop, mode: params.get('mode') === 'ground' ? 'ground' : 'aerial' };
}

for (const shot of shots) picker.add(new Option(`${shot.label} (${shot.name})`, shot.name));
for (const stop of tourStops) picker.add(new Option(`탐방: ${stop.name}`, `stop:${stop.label}`));
picker.addEventListener('change', () => {
  const value = picker.value;
  void apply(value.startsWith('stop:') ? { name: value, label: value, stop: value.slice(5) } : shots.find(shot => shot.name === value)!);
});
document.querySelector('#aerial')!.addEventListener('click', () => {
  const view = tour.describe();
  if (view.mode === 'aerial') return;
  const [x, z] = view.at, y = campusHeight(x, z);
  tour.frame({ position: [x - Math.sin(view.yaw) * 90, y + 75, z - Math.cos(view.yaw) * 90], focus: [x, y + 6, z], fov: 42 });
});
document.querySelector('#ground')!.addEventListener('click', () => {
  const view = tour.describe();
  if (view.mode === 'aerial') {
    const [x, , z] = view.focus;
    tour.walkTo(x, z, Math.atan2(x - view.position[0], z - view.position[2]));
  }
  canvas.focus();
});
document.querySelector('#copy')!.addEventListener('click', () => void navigator.clipboard?.writeText(JSON.stringify(tour.describe())));
setInterval(() => {
  const { calls, triangles } = tour.stats();
  readout.textContent = `${JSON.stringify(tour.describe())}\n드로우콜 ${calls} · 삼각형 ${(triangles / 1e6).toFixed(2)}M`;
}, 250);

const initial = fromAddress();
if (['shot', 'capture'].some(key => new URLSearchParams(location.search).has(key))) document.body.dataset.shot = '';
void ready.then(() => initial && apply(initial));

declare global {
  interface Window {
    campusPreview?: { ready: Promise<void>; show: (name: string) => Promise<void>; describe: typeof tour.describe; stats: typeof tour.stats };
  }
}
window.campusPreview = {
  ready,
  show(name: string) {
    const shot = shots.find(item => item.name === name);
    if (!shot) return Promise.reject(new Error(`시점 '${name}'이 scripts/campus-shots.json에 없어요.`));
    return apply(shot);
  },
  describe: tour.describe,
  stats: tour.stats,
};
