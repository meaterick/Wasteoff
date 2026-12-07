import { useEffect, useRef } from 'react';
import { Map, Minus, Plus } from 'lucide-react';
import { campusBounds, campusBuildings, campusLandmarks, campusRoutes, homes, plaza, stadium, waterfall } from './market/campusLayout';
import { house, homePose, room, type Pose } from './market/layout';

const places = [
  { x: homePose.x, z: homePose.z, label: '집', color: '#f0cc91' },
  { x: 0, z: room.front, label: '마트', color: '#80ddb0' },
  ...campusLandmarks.map(site => ({ ...site, color: '#aecded' })),
];

export function CampusMap({ pose, overview, onToggle }: { pose: () => Pose | undefined; overview: boolean; onToggle: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current!;
    const ctx = element.getContext('2d');
    if (!ctx) return;
    let animation = 0;
    let last = -Infinity;
    const draw = (time: number) => {
      animation = requestAnimationFrame(draw);
      if (time - last < 90) return;
      last = time;
      const w = element.clientWidth;
      const h = element.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(2, devicePixelRatio || 1);
      const px = Math.round(w * ratio);
      const py = Math.round(h * ratio);
      if (element.width !== px || element.height !== py) {
        element.width = px;
        element.height = py;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const p = pose() ?? homePose;
      const { left, right, back, front } = campusBounds;
      const scale = overview ? Math.min((w - 28) / (right - left), (h - 30) / (front - back)) : w / 104;
      const focusX = overview ? (left + right) / 2 : p.x;
      const focusZ = overview ? (back + front) / 2 : p.z;
      const mx = (x: number) => w / 2 + (x - focusX) * scale;
      const mz = (z: number) => h / 2 + (z - focusZ) * scale;
      const block = (x: number, z: number, width: number, depth: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(mx(x - width / 2), mz(z - depth / 2), width * scale, depth * scale);
      };

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#192734';
      ctx.fillRect(0, 0, w, h);
      block((left + right) / 2, (back + front) / 2, right - left, front - back, '#253b3a');
      block(plaza.x, plaza.z, plaza.width, plaza.depth, '#77776c');
      block(stadium.x, stadium.z, stadium.width, stadium.depth, '#557765');
      block(waterfall.x, waterfall.z, waterfall.width, waterfall.depth, '#417287');
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const route of campusRoutes) {
        ctx.beginPath();
        route.points.forEach(([x, z], i) => i ? ctx.lineTo(mx(x), mz(z)) : ctx.moveTo(mx(x), mz(z)));
        ctx.lineWidth = Math.max(1, route.width * scale);
        ctx.strokeStyle = route.kind === 'road' ? '#657674' : '#a3a593';
        ctx.stroke();
      }
      for (const building of campusBuildings) block(building.x, building.z, building.width, building.depth, building.landmark ? '#909c92' : '#6d8279');
      for (const building of homes) block(building.x, building.z, building.width, building.depth, '#917f70');
      block(0, (house.back + house.front) / 2, house.right - house.left, house.back - house.front, '#c29d68');
      block(0, (room.rear + room.front) / 2, room.right - room.left, room.front - room.rear, '#55937a');

      ctx.font = '650 10px Pretendard, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const site of places) {
        if (overview && site.label === '집') continue;
        const x = mx(site.x);
        const z = mz(site.z);
        if (x < 4 || x > w - 4 || z < 5 || z > h - 5) continue;
        ctx.fillStyle = site.color;
        ctx.beginPath();
        ctx.arc(x, z, 2.15, 0, Math.PI * 2);
        ctx.fill();
        const key = ['마트', '정문', '중앙도서관', '평화의광장', '대운동장', '행복기숙사'].includes(site.label);
        if (overview && !key) continue;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#1b2d36';
        const ly = z + (overview && site.label === '마트' ? 8 : -8);
        ctx.strokeText(site.label, x, ly);
        ctx.fillText(site.label, x, ly);
      }

      ctx.save();
      ctx.translate(mx(p.x), mz(p.z));
      ctx.rotate(p.yaw);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(5.1, 5);
      ctx.lineTo(0, 2.9);
      ctx.lineTo(-5.1, 5);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#315e94';
      ctx.stroke();
      ctx.restore();
    };
    draw(performance.now());
    return () => cancelAnimationFrame(animation);
  }, [pose, overview]);

  return (
    <aside className={'campus-map' + (overview ? ' campus-map--overview' : '')} aria-label="죽전캠퍼스 길 안내">
      <button className="campus-map-toggle" type="button" aria-expanded={overview} onClick={onToggle}
        title={overview ? '주변 지도 보기' : '전체 캠퍼스 지도 보기'}>
        <Map size={15} aria-hidden="true" /><span>죽전캠퍼스</span>
        {overview ? <Minus size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
      </button>
      <canvas ref={canvas} role="img" aria-label={overview ? '죽전캠퍼스 전체 지도' : '현재 위치와 주변 길 지도'} />
    </aside>
  );
}
