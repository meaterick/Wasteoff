import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Box, Camera, Menu, Play, Coins, Crosshair, Hand, Keyboard, Maximize, Minimize, Mouse, Plus, Settings2, ShoppingBasket, Store as StoreIcon, UserRound, Wallet,
} from 'lucide-react';
import type { Destination, Item } from './catalog';
import { CampusMap } from './CampusMap';
import { isInsideMart, type Pose } from './market/layout';
import type { ShelfTag } from './market/textures';
import { aimLabel, defaultQuality, mountWorld, type CameraMode, type Movement, type Quality } from './market/view';
import type { OtherShopper, Target } from './market/world';
import { Minimap } from './Minimap';

export type Hud = { budget: string; points: string; cartCount: number; cartTotal: string; countdown?: string };

export type ShelfChoice = { price: string; expiry?: string; benefit?: string };

export type Navigation = { destination: Destination; sequence: number };
type Props = {
  items: Item[];
  tags: Record<string, ShelfTag | undefined>;
  others: OtherShopper[];
  onPose: (pose: Pose) => void;
  storeName: string;
  mode: CameraMode;
  onMode: (mode: CameraMode) => void;
  onInspect: (target: Target) => void;
  inventory: Record<string, number>;
  carrying: boolean;
  clock: string;
  paused: boolean;
  overlayOpen: boolean;
  onShopShortcut: (sheet: 'cart' | 'go') => void;
  navigation?: Navigation;
  hud: Hud;
  /** 참가자 화면 전체를 3D 매장으로 쓰고, 정보는 위에 띄웁니다. */
  immersive?: boolean;
  /** 몰입형 메뉴(≡)에 덧붙일 항목 */
  menuExtra?: React.ReactNode;
  /** 오늘 아직 마트에 안 들어옴: 집에서 시작하고, 걸어서 마트 문을 지나면 onEnterStore */
  outside?: boolean;
  onEnterStore?: () => void;
  onQuickEnter: () => void;
  busy: boolean;
  /** 상품을 바로 집기와, 조준한 상품의 앞쪽·뒤쪽 설명(유통기한·가격) */
  onPick?: (sku: string, where: 'front' | 'back') => void;
  describe?: (sku: string) => { front?: ShelfChoice; back?: ShelfChoice };
};
const pad = [
  { id: 'forward', label: '앞으로 이동', Icon: ArrowUp },
  { id: 'left', label: '왼쪽으로 이동', Icon: ArrowLeft },
  { id: 'back', label: '뒤로 이동', Icon: ArrowDown },
  { id: 'right', label: '오른쪽으로 이동', Icon: ArrowRight },
] as const;

export default function WalkStage({ items, tags, others, onPose, storeName, mode, onMode, onInspect, inventory, carrying, clock, paused, overlayOpen, onShopShortcut, navigation, hud, immersive = false, menuExtra, outside = false, onEnterStore, onQuickEnter, busy, onPick, describe }: Props) {
  const [menu, setMenu] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<ReturnType<typeof mountWorld>>();
  const inspect = useRef(onInspect);
  const arrive = useRef(onEnterStore);
  const picker = useRef(onPick);
  useEffect(() => { picker.current = onPick; }, [onPick]);
  const away = useRef(outside);
  useEffect(() => { arrive.current = onEnterStore; away.current = outside; }, [onEnterStore, outside]);
  const pose = useRef(onPose);
  const toggle = useRef(() => onMode(mode === 'first' ? 'third' : 'first'));
  const [aim, setAim] = useState<Target | null>(null);
  const [failed, setFailed] = useState(false);
  const [help, setHelp] = useState(false);
  const [onCampus, setOnCampus] = useState(outside);
  const [campusOverview, setCampusOverview] = useState(false);
  const [locked, setLocked] = useState(false);
  // 마우스(PC)에서는 게임처럼: 플레이 중에는 마우스를 잠가 포인터를 숨기고, Esc로 풀리면 일시정지 메뉴를 띄웁니다.
  const [canLock] = useState(() => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches
    && typeof HTMLCanvasElement !== 'undefined' && 'requestPointerLock' in HTMLCanvasElement.prototype);
  const [started, setStarted] = useState(false);
  const [lockError, setLockError] = useState(false);
  // 터치 조작 설정(휴대폰·태블릿): 감도, 좌우·상하 반전, 이동 버튼 위치. 이 기기에 저장합니다.
  type TouchSettings = { sensitivity: number; invertX: boolean; invertY: boolean; padSide: 'left' | 'right' };
  const touchDevice = typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches));
  const [touch, setTouch] = useState<TouchSettings>(() => {
    // 기본은 반전 없음. 예전 기본값(반전)이 저장된 기기도 새 기본값으로 시작하도록 저장 이름을 바꿨어요.
    const fallback: TouchSettings = { sensitivity: 1, invertX: false, invertY: false, padSide: 'left' };
    try { return { ...fallback, ...JSON.parse(localStorage.getItem('wasteoff-touch-v2') ?? '{}') }; } catch { return fallback; }
  });
  const touchRef = useRef(touch);
  useEffect(() => {
    touchRef.current = touch;
    world.current?.setTouch(touch);
    try { localStorage.setItem('wasteoff-touch-v2', JSON.stringify(touch)); } catch { /* 저장 못 해도 동작 */ }
  }, [touch]);
  const [sensitivity, setSensitivity] = useState(() => {
    try { return Number(localStorage.getItem('wasteoff-sensitivity')) || 1; } catch { return 1; }
  });
  const [fullscreen, setFullscreen] = useState(false);
  const readPose = useCallback(() => world.current?.pose(), []);
  useEffect(() => {
    const change = () => setFullscreen(!!document.fullscreenElement && (document.fullscreenElement === viewport.current || document.fullscreenElement === document.documentElement));
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        // 몰입형은 화면 위 정보까지 함께 보이도록 문서 전체를 전체 화면으로 씁니다.
        await (immersive ? document.documentElement : viewport.current)?.requestFullscreen({ navigationUI: 'hide' });
        await world.current?.lock();
      }
    } catch { /* 전체 화면을 막은 브라우저는 창 안에서 계속 */ }
  }
  const [quality, setQuality] = useState<Quality>(() => {
    try { return (localStorage.getItem('wasteoff-quality') as Quality | null) ?? defaultQuality(); } catch { return defaultQuality(); }
  });
  useEffect(() => {
    world.current?.setQuality(quality);
    try { localStorage.setItem('wasteoff-quality', quality); } catch { /* 저장 못 해도 동작 */ }
  }, [quality]);
  useEffect(() => {
    const change = () => {
      const now = document.pointerLockElement === canvas.current;
      setLocked(now);
      if (now) { setStarted(true); setLockError(false); setMenu(false); }
    };
    const error = () => setLockError(true);
    document.addEventListener('pointerlockchange', change);
    document.addEventListener('pointerlockerror', error);
    return () => {
      document.removeEventListener('pointerlockchange', change);
      document.removeEventListener('pointerlockerror', error);
    };
  }, []);
  useEffect(() => {
    world.current?.setSensitivity(.0022 * sensitivity);
    try { localStorage.setItem('wasteoff-sensitivity', String(sensitivity)); } catch { /* 저장 못 해도 동작 */ }
  }, [sensitivity]);
  const gameMenu = immersive && canLock && !failed;
  // 상품 창·계산 등을 닫고 매장으로 돌아오면(방금 누른 클릭으로) 다시 마우스를 잠급니다. 안 되면 일시정지 메뉴가 남습니다.
  const wasPaused = useRef(paused);
  useEffect(() => {
    if (gameMenu && wasPaused.current && !paused && !help) void world.current?.lock();
    wasPaused.current = paused;
  }, [paused, help, gameMenu]);
  function resume() {
    setHelp(false);
    setLockError(false);
    void world.current?.lock();
  }

  useEffect(() => { inspect.current = onInspect; }, [onInspect]);
  useEffect(() => { pose.current = onPose; }, [onPose]);
  useEffect(() => { toggle.current = () => onMode(mode === 'first' ? 'third' : 'first'); }, [mode, onMode]);
  useEffect(() => {
    function lost(event?: Event) {
      if (event) console.error('WebGL 컨텍스트를 잃었어요', event);
      world.current?.dispose();
      world.current = undefined;
      setFailed(true);
    }
    try {
      world.current = mountWorld({
        canvas: canvas.current!, viewport: viewport.current!, items,
        onPose: next => { setOnCampus(!isInsideMart(next)); pose.current(next); },
        onAim: setAim,
        onInspect: target => inspect.current(target), onMode: () => toggle.current(), onLost: lost, quality,
        onEnterStore: () => { if (away.current) arrive.current?.(); },
        onPick: (sku, where) => picker.current?.(sku, where),
      });
      if (outside) world.current.goHome();
      world.current.setTouch(touchRef.current);
    } catch (error) {
      console.error('3D 매장을 열지 못했어요', error);
      lost();
    }
    return () => {
      world.current?.dispose();
      world.current = undefined;
    };
  // 상품 구성은 실험마다 고정이라 처음 받은 목록으로 매장을 한 번 짓습니다.
  }, []);

  // 새 날이 시작되면(아직 마트에 안 들어옴) 집에서 다시 출발합니다.
  const wasOutside = useRef(outside);
  useEffect(() => {
    if (outside && !wasOutside.current) world.current?.goHome();
    wasOutside.current = outside;
  }, [outside]);
  useEffect(() => { world.current?.changeCamera(mode); }, [mode]);
  useEffect(() => { world.current?.setTags(tags); }, [tags]);
  useEffect(() => { world.current?.setOthers(others); }, [others]);
  useEffect(() => { world.current?.setInventory(inventory, carrying, hud.cartCount); }, [inventory, carrying, hud.cartCount]);
  const overlay = paused || overlayOpen || menu || help;
  useEffect(() => { world.current?.setPaused(overlay); }, [overlay]);
  useEffect(() => {
    if (overlay) return;
    function handleShortcut(event: KeyboardEvent) {
      if (document.pointerLockElement !== canvas.current) return;
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.code !== 'KeyB' && event.code !== 'KeyM') return;
      if (immersive && onCampus && event.code === 'KeyM') {
        event.preventDefault();
        setCampusOverview(value => !value);
        return;
      }
      if (outside) return;
      event.preventDefault();
      onShopShortcut(event.code === 'KeyB' ? 'cart' : 'go');
    }
    addEventListener('keydown', handleShortcut);
    return () => removeEventListener('keydown', handleShortcut);
  }, [outside, overlay, onShopShortcut, immersive, onCampus]);
  useEffect(() => {
    if (overlayOpen) { setMenu(false); setHelp(false); }
  }, [overlayOpen]);
  useEffect(() => {
    if (navigation) world.current?.go(navigation.destination);
  }, [navigation]);

  // 상품과 계산대만 안내합니다(진열대 전체는 집을 게 없어 표시하지 않음).
  const targetName = overlay || (gameMenu && !locked) || outside ? '' : aimLabel(aim, items);
  const choices = aim?.type === 'item' && targetName ? describe?.(aim.sku) : undefined;
  function press(direction: Movement, held: boolean) {
    world.current?.move(direction, held);
  }

  return (
    <div className={'walk-stage' + (fullscreen ? ' walk-stage--game' : '') + (immersive ? ' walk-stage--immersive' : '') + (touch.padSide === 'right' ? ' pad-right' : '') + (touchDevice ? ' touch-play' : '')} ref={viewport} data-camera={mode}>
      <canvas className="walk-canvas" tabIndex={failed ? -1 : 0} ref={canvas} hidden={failed}
        aria-label={onCampus
          ? (touchDevice ? '3D 죽전캠퍼스. 조이스틱으로 이동하고 화면을 밀어 둘러보세요.' : '3D 죽전캠퍼스. WASD로 이동하고 M으로 캠퍼스 지도를 보세요.')
          : (touchDevice ? '3D 매장. 조이스틱으로 이동하고 화면을 밀어 둘러보세요.' : '3D 매장. WASD로 이동하고 E로 상호작용하세요.')} />
      {immersive && !failed && (!gameMenu || paused) && <div className="imm-menu-wrap">
        <button type="button" className="imm-icon" aria-label="메뉴" aria-expanded={menu} onClick={() => setMenu(!menu)}><Menu /></button>
        {menu && <div className="imm-menu-pop" role="group" aria-label="매장 설정" onClick={() => setMenu(false)}>
          <button type="button" onClick={() => onMode(mode === 'first' ? 'third' : 'first')}>{mode === 'first' ? <UserRound size={16} /> : <Camera size={16} />} {mode === 'first' ? '3인칭으로 보기' : '1인칭으로 보기'}</button>
          <button type="button" onClick={() => void toggleFullscreen()}>{fullscreen ? <Minimize size={16} /> : <Maximize size={16} />} {fullscreen ? '전체 화면 끝내기' : '전체 화면'}</button>
          <label className="imm-menu-row" onClick={event => event.stopPropagation()}><Box size={16} /> 그래픽
            <select value={quality} onChange={event => setQuality(event.target.value as Quality)}>
              <option value="high">높음</option><option value="medium">보통</option><option value="low">낮음</option>
            </select></label>
          <button type="button" onClick={() => setHelp(true)}><Hand size={16} /> 조작법</button>
          {touchDevice && <div className="imm-touch" onClick={event => event.stopPropagation()}>
            <strong>터치 조작</strong>
            <label className="imm-menu-row">감도
              <input type="range" min={.4} max={2.5} step={.1} value={touch.sensitivity} onChange={event => setTouch({ ...touch, sensitivity: Number(event.target.value) })} aria-valuetext={`${touch.sensitivity.toFixed(1)}배`} />
              <output className="tabular">{touch.sensitivity.toFixed(1)}</output></label>
            <label className="imm-menu-row">좌우 반전<input type="checkbox" checked={touch.invertX} onChange={event => setTouch({ ...touch, invertX: event.target.checked })} /></label>
            <label className="imm-menu-row">상하 반전<input type="checkbox" checked={touch.invertY} onChange={event => setTouch({ ...touch, invertY: event.target.checked })} /></label>
            <div className="imm-menu-row">조이스틱 위치
              <span className="imm-seg">
                <button type="button" aria-pressed={touch.padSide === 'left'} onClick={() => setTouch({ ...touch, padSide: 'left' })}>왼쪽</button>
                <button type="button" aria-pressed={touch.padSide === 'right'} onClick={() => setTouch({ ...touch, padSide: 'right' })}>오른쪽</button>
              </span></div>
          </div>}
          {menuExtra}
        </div>}
      </div>}
      {!immersive && <div className="scene-head">
        <div className="scene-location">
          <span className="location-icon"><StoreIcon size={18} aria-hidden="true" /></span>
          <span><strong>{storeName}</strong><small>{clock}</small></span>
        </div>
        <div className="camera-group" role="group" aria-label="카메라 시점">
          <button type="button" aria-pressed={mode === 'first'} disabled={failed}
            onClick={() => { onMode('first'); canvas.current?.focus({ preventScroll: true }); }}><Camera size={16} /> 1인칭</button>
          <button type="button" aria-pressed={mode === 'third'} disabled={failed}
            onClick={() => { onMode('third'); canvas.current?.focus({ preventScroll: true }); }}><UserRound size={16} /> 3인칭</button>
        </div>
      </div>}
      {failed ? (
        <div className="scene-unavailable" role="status">
          <Box size={32} aria-hidden="true" />
          <strong>3D 화면을 열 수 없어요</strong>
          <span>다시 불러오려면 페이지를 새로고침해 주세요.</span>
        </div>
      ) : (
        <>
          <span className={'reticle' + (aim ? ' reticle--active' : '')} aria-hidden="true" hidden={overlay || (gameMenu && !locked)} />
          {!immersive && <div className="hud-map"><Minimap pose={readPose} size={fullscreen ? 184 : 132} /></div>}
          {immersive && onCampus && !overlay && (!gameMenu || locked) && (
            <CampusMap pose={readPose} overview={campusOverview} onToggle={() => setCampusOverview(value => !value)} />
          )}
          {fullscreen && !immersive && <>
            {!immersive && <div className="hud-top"><strong>{storeName}</strong><span>{clock}</span>{hud.countdown && <span className="hud-countdown">{hud.countdown}</span>}</div>}
            <div className="hud-left">
              <span><Wallet size={18} aria-hidden="true" /><small>예산</small><strong>{hud.budget}</strong></span>
              <span><Coins size={18} aria-hidden="true" /><small>포인트</small><strong>{hud.points}</strong></span>
            </div>
            {!immersive && <div className="hud-right"><ShoppingBasket size={22} aria-hidden="true" /><span><strong>{hud.cartCount}</strong><small>개 · {hud.cartTotal}</small></span></div>}
          </>}
          {!gameMenu && !locked && mode === 'first' && !help && !paused && <button type="button" className="play-hint" onClick={() => void world.current?.lock()}>
            <Mouse size={16} aria-hidden="true" /> 클릭해서 매장 둘러보기 <small>WASD 이동 · Shift 달리기 · E 집기 · Esc 해제</small></button>}
          {targetName && choices && <div className="aim-pick" role="group" aria-label={`${targetName} 담기`}>
            <strong className="aim-product">{targetName}</strong>
            {choices.front ? (
              <div className="aim-options">
                {(['front', 'back'] as const).map(side => {
                  const choice = choices[side];
                  if (!choice) return null;
                  return (
                    <button key={side} type="button" className="aim-option" disabled={busy} onClick={() => world.current?.interact(side)}>
                      <span className="aim-option-title">{side === 'front' ? '앞쪽에서 담기' : '뒤쪽에서 담기'}
                        {touchDevice ? <Plus size={15} aria-hidden="true" /> : <kbd aria-hidden="true">{side === 'front' ? 'E' : 'Q'}</kbd>}
                      </span>
                      <strong className="tabular">{choice.price}</strong>
                      {(choice.expiry || choice.benefit) && <span className="aim-option-meta">
                        {choice.expiry && <small>{choice.expiry}</small>}
                        {choice.benefit && <span className="aim-benefit">{choice.benefit}</span>}
                      </span>}
                    </button>
                  );
                })}
              </div>
            ) : <span className="aim-pick-empty">품절</span>}
          </div>}
          {targetName && aim?.type === 'area' && <button className="aim-action" type="button" onClick={() => world.current?.interact()}>
            {!touchDevice && <kbd aria-hidden="true">E</kbd>} 계산대 열기 <ArrowRight size={15} aria-hidden="true" />
          </button>}
          {touchDevice ? (!overlay && <Joystick onMove={(x, y) => world.current?.setStick(x, y)} side={touch.padSide} />)
            : <div className="movement-pad" role="group" aria-label="매장 이동">
            {pad.map(({ id, label, Icon }) => (
              <button key={id} type="button" className={'move-' + id} aria-label={label}
                onPointerDown={event => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  press(id, true);
                }}
                onPointerUp={() => press(id, false)} onPointerCancel={() => press(id, false)} onLostPointerCapture={() => press(id, false)}
                onKeyDown={event => {
                  if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); press(id, true); }
                }}
                onKeyUp={event => {
                  if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); press(id, false); }
                }}
                onBlur={() => press(id, false)}
              ><Icon size={18} aria-hidden="true" /></button>
            ))}
          </div>}
          {!immersive && <div className="scene-foot">
            <div className="key-legend"><Keyboard size={17} aria-hidden="true" /><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 이동</span><span><kbd>Shift</kbd> 달리기</span><span><kbd>Space</kbd> 점프</span><span><kbd>C</kbd> 앉기</span><span><kbd>E</kbd> 집기</span></div>
            <div className="scene-tools">
              <button type="button" onClick={() => void toggleFullscreen()} title={fullscreen ? '전체 화면 끝내기' : '게임 모드(전체 화면)'} aria-label={fullscreen ? '전체 화면 끝내기' : '게임 모드(전체 화면)'}>
                {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />} {fullscreen ? '창 모드' : '게임 모드'}</button>
              <button type="button" className="lock-button" onClick={() => void world.current?.lock()}
                title="마우스 고정 · Esc로 해제" aria-label="마우스 고정"><Crosshair size={17} /></button>
              <label className="quality-select"><span className="sr-only">그래픽 품질</span>
                <select value={quality} onChange={event => setQuality(event.target.value as Quality)} aria-label="그래픽 품질">
                  <option value="high">그래픽 높음</option><option value="medium">그래픽 보통</option><option value="low">그래픽 낮음</option>
                </select></label>
              <button type="button" aria-expanded={help} onClick={() => setHelp(!help)}><Hand size={15} /> 조작</button>
            </div>
          </div>}
          {gameMenu && !locked && !overlay && <div className="imm-pause" onClick={event => { if (event.target === event.currentTarget) resume(); }}>
            <div className="imm-pause-card" role="region" aria-labelledby="pause-title">
              <h2 id="pause-title">{started ? '장보기 일시정지' : outside ? '오늘의 장보기' : storeName}</h2>
              <p className="imm-pause-sub">{started ? '계속하면 다시 마우스로 둘러볼 수 있어요.'
                : outside ? '집에서 마트나 죽전캠퍼스로 걸어갈 수 있어요. WASD 이동 · Shift 달리기 · M 지도' : 'WASD 이동 · 마우스 시선 · E/Q 담기 · B 장바구니 · M 이동 · Esc 메뉴'}</p>
              <button type="button" className="imm-pause-primary" onClick={resume}><Play size={18} /> {started ? '계속하기' : outside ? '집에서 출발하기' : '매장 둘러보기 시작'}</button>
              {outside && <button type="button" className="imm-pause-quick" disabled={busy} onClick={onQuickEnter}>마트로 바로 가기 <ArrowRight size={16} aria-hidden="true" /></button>}
              {lockError && <p className="imm-pause-note" role="status">브라우저가 잠시 막았어요. 1초 뒤 다시 눌러 주세요.</p>}
              <details className="imm-pause-settings">
                <summary><Settings2 size={17} aria-hidden="true" /> 설정 및 메뉴</summary>
                <div className="imm-pause-list">
                  <button type="button" onClick={() => onMode(mode === 'first' ? 'third' : 'first')}>{mode === 'first' ? <UserRound size={16} /> : <Camera size={16} />} {mode === 'first' ? '3인칭으로 보기' : '1인칭으로 보기'}</button>
                  <button type="button" onClick={() => void toggleFullscreen()}>{fullscreen ? <Minimize size={16} /> : <Maximize size={16} />} {fullscreen ? '전체 화면 끝내기' : '전체 화면'}</button>
                  <label className="imm-menu-row"><Box size={16} /> 그래픽
                    <select value={quality} onChange={event => setQuality(event.target.value as Quality)}>
                      <option value="high">높음</option><option value="medium">보통</option><option value="low">낮음</option>
                    </select></label>
                  <label className="imm-menu-row"><Mouse size={16} /> 마우스 감도
                    <input type="range" min={.4} max={2.5} step={.1} value={sensitivity} onChange={event => setSensitivity(Number(event.target.value))} aria-valuetext={`${sensitivity.toFixed(1)}배`} />
                    <output className="tabular">{sensitivity.toFixed(1)}</output></label>
                  <button type="button" onClick={() => setHelp(true)}><Hand size={16} /> 조작법</button>
                  {menuExtra}
                </div>
              </details>
            </div>
          </div>}
          {help && <div className="scene-help">
            <strong>매장 조작</strong>
            {touchDevice ? <>
              <p><Hand size={15} aria-hidden="true" /> 조이스틱으로 걷고, 다른 손가락으로 화면을 밀어 둘러봐요.</p>
              <p><ShoppingBasket size={15} aria-hidden="true" /> 상품을 바라본 뒤 앞쪽 또는 뒤쪽에서 담기를 눌러요.</p>
            </> : <>
              <p><Mouse size={15} aria-hidden="true" /> 마우스로 둘러보고 WASD로 이동해요. Esc로 일시정지할 수 있어요.</p>
              <p><Keyboard size={15} aria-hidden="true" /> E/Q 상품 담기 · B 장바구니 · M 매장 이동 · V 시점 전환</p>
              <p><Keyboard size={15} aria-hidden="true" /> Shift 달리기 · Space 점프 · C 앉기</p>
            </>}
            <p><Box size={15} aria-hidden="true" /> 화면이 느리면 메뉴에서 그래픽 품질을 낮춰 보세요.</p>
            <button type="button" onClick={() => { if (gameMenu) resume(); else { setHelp(false); canvas.current?.focus({ preventScroll: true }); } }}>매장으로 돌아가기</button>
          </div>}
        </>
      )}
    </div>
  );
}

/** 화면 조이스틱(휴대폰): 누른 곳에서 끄는 만큼 그 방향·세기로 걷고, 끝까지 밀면 달려요. 손을 떼면 멈춰요. */
function Joystick({ onMove, side }: { onMove: (x: number, y: number) => void; side: 'left' | 'right' }) {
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
  function release() {
    pointer.current = undefined;
    setKnob({ x: 0, y: 0, active: false });
    onMove(0, 0);
  }
  return (
    <div ref={base} className={'joystick joystick--' + side + (knob.active ? ' joystick--active' : '')} role="application" aria-label="이동 조이스틱"
      onPointerDown={event => { event.preventDefault(); pointer.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); update(event); }}
      onPointerMove={event => { if (pointer.current === event.pointerId) update(event); }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
      <span className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
