import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWalkMotion, eyeHeight, jump, stepWalkMotion } from '../src/market/walkControls.ts';

function advance(codes, stick = { x: 0, y: 0 }) {
  const motion = createWalkMotion();
  const keys = new Set(codes);
  const pad = new Set();
  for (let frame = 0; frame < 180; frame++) {
    stepWalkMotion(motion, keys, pad, stick, false, 0, 1 / 60,
      (x, z) => ({ x: x !== 0, z: z !== 0 }));
  }
  return motion;
}

const near = (actual, expected, epsilon = .01) => assert.ok(Math.abs(actual - expected) < epsilon, `${actual} ≈ ${expected}`);

test('shared walking keeps the mart speed, normalized diagonals, and forward-only sprint', () => {
  near(advance(['KeyW']).velocity.z, -2.7);
  const diagonal = advance(['ArrowUp', 'ArrowRight']).velocity;
  near(Math.hypot(diagonal.x, diagonal.z), 2.7);
  near(advance(['KeyW', 'ShiftLeft']).velocity.z, -4.8);
  near(advance(['KeyS', 'ShiftLeft']).velocity.z, 2.7);
  const crouch = advance(['KeyW', 'ShiftLeft', 'ControlLeft']);
  near(crouch.velocity.z, -1.35);
  near(crouch.eye, 1.12);
});

test('joystick keeps the same dead zone, walking range, and full-tilt sprint', () => {
  assert.equal(advance([], { x: 0, y: -.11 }).velocity.z, 0);
  near(advance([], { x: 0, y: -.51 }).velocity.z, -1.35);
  near(advance([], { x: 0, y: -1 }).velocity.z, -4.8);
});

test('jump lands, and a blocked axis stops immediately while the other can move', () => {
  const motion = createWalkMotion();
  const keys = new Set(['KeyW', 'KeyD']);
  const pad = new Set();
  const stick = { x: 0, y: 0 };
  assert.equal(jump(motion), true);
  assert.equal(jump(motion), false);
  let peak = 0;
  for (let frame = 0; frame < 60; frame++) {
    stepWalkMotion(motion, keys, pad, stick, false, 0, 1 / 60, () => ({ x: false, z: true }));
    peak = Math.max(peak, motion.height);
    assert.equal(motion.velocity.x, 0);
  }
  assert.ok(peak > .53 && peak < .59);
  assert.equal(motion.height, 0);
  assert.equal(motion.eye, eyeHeight);
  assert.ok(motion.velocity.z < 0);
});
