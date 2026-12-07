// 게임식 미니맵: 매장 평면, 진열대(코너 이름), 계산대, 내 위치와 바라보는 방향
import { useEffect, useRef } from 'react';
import { departments } from './catalog';
import { counter, destinations, fixtures, room } from './market/layout';

const width = room.right - room.left;
const depth = room.pavement - room.rear;

export function Minimap({ pose, size = 168 }: { pose: () => { x: number; z: number; yaw: number } | undefined; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current!;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = size * ratio;
    element.height = size * ratio;
    const context = element.getContext('2d');
    if (!context) return;
    context.scale(ratio, ratio);
    const scale = (size - 16) / Math.max(width, depth);
    const map = (x: number, z: number) => [8 + (x - room.left) * scale, 8 + (z - room.rear) * scale] as const;
    let frame = 0;
    let lastDraw = -Infinity;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (time - lastDraw < 80) return;
      lastDraw = time;
      context.clearRect(0, 0, size, size);
      context.fillStyle = 'rgba(14, 19, 25, .78)';
      context.beginPath();
      context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      context.fill();
      context.save();
      context.beginPath();
      context.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
      context.clip();
      const [rx, rz] = map(room.left, room.rear);
      context.fillStyle = 'rgba(236, 232, 220, .16)';
      context.fillRect(rx, rz, width * scale, (room.front - room.rear) * scale);
      context.strokeStyle = 'rgba(236, 232, 220, .55)';
      context.lineWidth = 1;
      context.strokeRect(rx, rz, width * scale, (room.front - room.rear) * scale);
      context.font = '600 8px Pretendard, system-ui, sans-serif';
      context.textAlign = 'center';
      for (const department of departments) {
        const fixture = fixtures[department.id];
        const [x, z] = map(fixture.x - fixture.width / 2, fixture.z - fixture.depth / 2);
        context.fillStyle = '#3f7a5a';
        context.fillRect(x, z, fixture.width * scale, fixture.depth * scale);
        const label = destinations[department.id];
        const [lx, lz] = map(label.x, label.z);
        context.fillStyle = 'rgba(244, 245, 247, .85)';
        context.fillText(department.name.split('·')[0], lx, lz + 3);
      }
      const [cx, cz] = map(counter.x - counter.width / 2, counter.z - counter.depth / 2);
      context.fillStyle = '#f38020';
      context.fillRect(cx, cz, counter.width * scale, counter.depth * scale);
      const [dx, dz] = map(-1.1, room.front - .05);
      context.fillStyle = '#7fb6c2';
      context.fillRect(dx, dz, 2.2 * scale, 3);
      const current = pose();
      if (current) {
        const [px, pz] = map(current.x, current.z);
        const fx = Math.sin(current.yaw);
        const fz = -Math.cos(current.yaw);
        const cone = context.createRadialGradient(px, pz, 0, px, pz, 28);
        cone.addColorStop(0, 'rgba(255, 255, 255, .45)');
        cone.addColorStop(1, 'rgba(255, 255, 255, 0)');
        context.fillStyle = cone;
        context.beginPath();
        context.moveTo(px, pz);
        const angle = Math.atan2(fz, fx);
        context.arc(px, pz, 28, angle - .55, angle + .55);
        context.closePath();
        context.fill();
        context.fillStyle = '#ffffff';
        context.strokeStyle = '#0b5cd5';
        context.lineWidth = 2;
        context.beginPath();
        context.arc(px, pz, 4.2, 0, Math.PI * 2);
        context.fill();
        context.stroke();
      }
      context.restore();
      context.strokeStyle = 'rgba(244, 245, 247, .35)';
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
      context.stroke();
    };
    draw(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [pose, size]);
  return <canvas ref={canvas} className="minimap" style={{ width: size, height: size }} aria-hidden="true" />;
}
