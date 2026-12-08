import { useRef, useState } from 'react';
import './walkJoystick.css';

/** 화면 조이스틱(휴대폰): 누른 곳에서 끄는 만큼 그 방향·세기로 걷고, 끝까지 밀면 달려요. 손을 떼면 멈춰요. */
export function WalkJoystick({ onMove, side }: { onMove: (x: number, y: number) => void; side: 'left' | 'right' }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });
  const pointer = useRef<number>();
  function update(event: React.PointerEvent) {
    const box = base.current!.getBoundingClientRect();
    const radius = box.width * .34;
    let dx = event.clientX - (box.left + box.width / 2);
    let dy = event.clientY - (box.top + box.height / 2);
    const length = Math.hypot(dx, dy);
    if (length > radius) { dx = dx / length * radius; dy = dy / length * radius; }
    setKnob({ x: dx, y: dy, active: true });
    onMove(dx / radius, dy / radius);
  }
  function release(event: React.PointerEvent) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = undefined;
    setKnob({ x: 0, y: 0, active: false });
    onMove(0, 0);
  }
  return (
    <div ref={base} className={'joystick joystick--' + side + (knob.active ? ' joystick--active' : '')} role="application" aria-label="이동 조이스틱"
      onPointerDown={event => { event.preventDefault(); if (pointer.current !== undefined) return; pointer.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); update(event); }}
      onPointerMove={event => { if (pointer.current === event.pointerId) update(event); }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
      <span className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
