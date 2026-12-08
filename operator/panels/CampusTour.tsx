import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Footprints, Landmark, Map, MapPin, Maximize, Minimize, Mountain, Play, ScanLine, Settings2 } from 'lucide-react';
import { CampusMap } from '../../src/CampusMap';
import { WalkJoystick } from '../../src/WalkJoystick';
import { campusOverview, centralView, entranceView, mountCampusTour, tourStops, type GroundCamera, type TourDirection, type TourMarker, type TourMode } from '../../src/market/campusTour';
import { isTouchDevice, readMouseSensitivity, readTouchSettings, saveTouchSettings } from '../../src/market/walkControls';
import './campusTour.css';

const movement = [
  { direction: 'forward', label: '앞으로', Icon: ArrowUp },
  { direction: 'left', label: '왼쪽', Icon: ArrowLeft },
  { direction: 'back', label: '뒤로', Icon: ArrowDown },
  { direction: 'right', label: '오른쪽', Icon: ArrowRight },
] as const;

const quickStops = ['정문', '범정관', '단국역사관', '들샘길', '중앙도서관', '혜당관', '평화의광장', '대운동장', '행복기숙사']
  .map(label => tourStops.findIndex(stop => stop.label === label));

export default function CampusTourPanel() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const viewer = useRef<ReturnType<typeof mountCampusTour>>();
  const [mode, setMode] = useState<TourMode>('aerial');
  const [stop, setStop] = useState(campusOverview);
  const [mapOpen, setMapOpen] = useState(false);
  const [overview, setOverview] = useState(true);
  const [labels, setLabels] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [groundCamera, setGroundCamera] = useState<GroundCamera>('first');
  const [locked, setLocked] = useState(false);
  const [paused, setPaused] = useState(false);
  const [preferences, setPreferences] = useState(false);
  const [touchDevice] = useState(isTouchDevice);
  const [touch, setTouch] = useState(readTouchSettings);
  const [sensitivity, setSensitivity] = useState(readMouseSensitivity);
  const pinNodes = useRef<(HTMLButtonElement | null)[]>([]);
  const pose = useCallback(() => viewer.current?.pose(), []);
  const updatePins = useCallback((positions: TourMarker[]) => {
    const shell = viewport.current;
    if (!shell) return;
    const { clientWidth: width, clientHeight: height } = shell;
    const narrow = width < 610;
    const occupied = [{ left: 5, right: Math.min(width - 6, 480), top: 0, bottom: 65 },
      { left: 4, right: Math.min(width - 6, 329), top: height - 88, bottom: height }];
    const shown = new Set<number>();
    for (const { index, x, y } of positions) {
      if (shown.size >= (narrow ? 10 : 27)) break;
      const pin = pinNodes.current[index];
      if (!pin) continue;
      const half = tourStops[index].label.length * (narrow ? 5.1 : 5.75) + 13;
      const px = Math.max(half + 5, Math.min(width - half - 5, x));
      const bounds = { left: px - half - 3, right: px + half + 3, top: y - 31, bottom: y + 5 };
      if (occupied.some(rect => bounds.left < rect.right && bounds.right > rect.left &&
        bounds.top < rect.bottom && bounds.bottom > rect.top)) continue;
      pin.style.left = `${px}px`;
      pin.style.top = `${y}px`;
      shown.add(index);
      occupied.push(bounds);
    }
    pinNodes.current.forEach((pin, index) => {
      if (pin) pin.hidden = !shown.has(index);
    });
  }, []);

  useEffect(() => {
    const element = canvas.current!;
    const shell = viewport.current!;
    const checkFullscreen = () => setFullscreen(document.fullscreenElement === shell);
    const handleContext = (event: Event) => {
      event.preventDefault();
      setFailed(true);
      viewer.current?.dispose();
      viewer.current = undefined;
    };
    element.addEventListener('webglcontextlost', handleContext);
    document.addEventListener('fullscreenchange', checkFullscreen);
    try {
      viewer.current = mountCampusTour(element, shell, updatePins, () => setLoading(false), {
        onCamera: setGroundCamera,
        onLock: setLocked,
        onMap: () => { setPreferences(false); setMapOpen(value => !value); },
        onPause: setPaused,
      });
    } catch (error) {
      console.error('죽전캠퍼스 3D 화면을 열지 못했어요', error);
      setFailed(true);
    }
    return () => {
      viewer.current?.dispose();
      viewer.current = undefined;
      element.removeEventListener('webglcontextlost', handleContext);
      document.removeEventListener('fullscreenchange', checkFullscreen);
    };
  }, [updatePins]);

  useEffect(() => {
    viewer.current?.setLabels(labels && mode === 'aerial');
  }, [labels, mode]);
  useEffect(() => {
    viewer.current?.setTouch(touch);
    saveTouchSettings(touch);
  }, [touch]);
  useEffect(() => {
    viewer.current?.setSensitivity(sensitivity);
    try { localStorage.setItem('wasteoff-sensitivity', String(sensitivity)); } catch { /* Storage is optional. */ }
  }, [sensitivity]);

  function navigate(next: TourMode, location = stop) {
    const target = next === 'ground' ? Math.max(0, location) : location;
    setMode(next);
    setStop(target);
    setOverview(next === 'aerial' && target === campusOverview);
    setMapOpen(false);
    setPreferences(false);
    viewer.current?.setView(next, target);
    if (next === 'ground') viewer.current?.focus();
  }

  async function toggleFullscreen() {
    const shell = viewport.current;
    if (!shell) return;
    try {
      if (document.fullscreenElement === shell) await document.exitFullscreen();
      else await shell.requestFullscreen();
    } catch {
      setFullscreen(false);
    }
  }

  function press(direction: TourDirection, down: boolean) {
    viewer.current?.move(direction, down);
  }

  const caption = stop >= 0 ? tourStops[stop].name : stop === entranceView ? '정문 전경 · 범정관' :
    stop === centralView ? '범정관에서 평화의광장까지' : '단국대학교 죽전캠퍼스';

  return (
    <section className="campus-tour" aria-label="운영자용 죽전캠퍼스 3D 체험">
      <div className="campus-tour-viewport" ref={viewport} data-mode={mode} data-camera={groundCamera} data-locked={locked}
        data-touch={touchDevice} data-pad-side={touch.padSide}>
        <canvas className="campus-tour-canvas" ref={canvas} tabIndex={failed ? -1 : 0}
          aria-label={mode === 'aerial' ? '죽전캠퍼스 3D 항공 보기. 끌어서 회전하고 휠로 확대합니다.' : '죽전캠퍼스 지상 탐방'} />
        {failed ? <div role="alert" className="campus-tour-error">3D 화면을 열 수 없습니다. WebGL을 지원하는 브라우저에서 다시 열어 주세요.</div> : <>
          {loading && <div role="status" className="campus-tour-loading">캠퍼스 3D 모델을 불러오는 중</div>}
          <div className="campus-tour-tools">
            <div className="campus-tour-modes" role="group" aria-label="체험 시점">
              <button type="button" aria-pressed={mode === 'aerial' && stop === campusOverview} onClick={() => navigate('aerial', campusOverview)}>
                <Mountain size={17} aria-hidden="true" /> 전체 전경
              </button>
              <button type="button" aria-pressed={mode === 'aerial' && stop === centralView} onClick={() => navigate('aerial', centralView)}>
                <ScanLine size={17} aria-hidden="true" /> 중앙 캠퍼스
              </button>
              <button type="button" aria-pressed={mode === 'ground'} onClick={() => navigate('ground')}>
                <Footprints size={17} aria-hidden="true" /> 지상 탐방
              </button>
            </div>
            {mode === 'ground' ? <button className="campus-tour-icon" type="button" title="1·3인칭 전환 (V)" aria-label="3인칭 시점"
              aria-pressed={groundCamera === 'third'} onClick={() => { viewer.current?.toggleCamera(); viewer.current?.focus(); }}>
              <Camera size={17} aria-hidden="true" />
            </button> : <button className="campus-tour-icon" type="button" title="건물 이름 보기" aria-label="건물 이름 보기"
              aria-pressed={labels} onClick={() => { setLabels(value => !value); setMapOpen(false); }}>
              <MapPin size={17} aria-hidden="true" />
            </button>}
            <button className="campus-tour-icon" type="button" title="미니맵 (M)" aria-label="미니맵" aria-expanded={mapOpen}
              onClick={() => { setPreferences(false); if (!mapOpen) setLabels(false); setMapOpen(value => !value); }}>
              <Map size={17} aria-hidden="true" />
            </button>
            <button className="campus-tour-icon" type="button" title={fullscreen ? '전체 화면 닫기' : '전체 화면'}
              aria-label={fullscreen ? '전체 화면 닫기' : '전체 화면'} onClick={() => void toggleFullscreen()}>
              {fullscreen ? <Minimize size={17} aria-hidden="true" /> : <Maximize size={17} aria-hidden="true" />}
            </button>
            {mode === 'ground' && <button className="campus-tour-icon" type="button" title="조작 설정" aria-label="조작 설정"
              aria-expanded={preferences} onClick={() => { setMapOpen(false); setPreferences(value => !value); }}>
              <Settings2 size={17} aria-hidden="true" />
            </button>}
          </div>
          {preferences && <div className="campus-tour-preferences" role="group" aria-label="시점과 이동 설정">
            <label>시점 감도
              <input type="range" min={.4} max={2.5} step={.1} value={touchDevice ? touch.sensitivity : sensitivity}
                onChange={event => {
                  const value = Number(event.target.value);
                  if (touchDevice) setTouch({ ...touch, sensitivity: value });
                  else setSensitivity(value);
                }} />
            </label>
            {touchDevice && <>
              <label>좌우 반전 <input type="checkbox" checked={touch.invertX} onChange={event => setTouch({ ...touch, invertX: event.target.checked })} /></label>
              <label>상하 반전 <input type="checkbox" checked={touch.invertY} onChange={event => setTouch({ ...touch, invertY: event.target.checked })} /></label>
              <label>조이스틱 위치 <select value={touch.padSide} onChange={event => setTouch({ ...touch, padSide: event.target.value === 'right' ? 'right' : 'left' })}>
                <option value="left">왼쪽</option><option value="right">오른쪽</option>
              </select></label>
            </>}
          </div>}
          {mapOpen && <CampusMap pose={pose} overview={overview} onToggle={() => setOverview(value => !value)} />}
          {mode === 'ground' && paused && <button className="campus-tour-icon campus-tour-resume" type="button"
            onClick={() => viewer.current?.resume(!touchDevice)}><Play size={17} aria-hidden="true" /> 탐방 계속하기</button>}
          <div className="campus-tour-pins" role="group" aria-label="캠퍼스 건물 이름" hidden={!labels || mode !== 'aerial'}>
            {tourStops.map((place, index) => <button key={place.name} type="button" hidden
              ref={node => { pinNodes.current[index] = node; }}
              onClick={() => navigate('aerial', index)} title={place.name}>{place.label}</button>)}
          </div>
          <div className="campus-tour-caption">
            <strong>{caption}</strong>
            <span>{mode === 'aerial' ? '끌어서 회전 · 스크롤 또는 두 손가락으로 확대'
              : touchDevice ? '조이스틱 이동 · 화면을 밀어 둘러보기'
              : `${groundCamera === 'third' ? '끌어서 둘러보기' : locked ? 'Esc로 마우스 해제' : '화면을 클릭해 둘러보기'} · WASD 이동 · Shift 달리기 · Space 점프 · C 앉기 · V 시점`}</span>
          </div>
          {mode === 'ground' && !loading && !paused && (touchDevice ? <>
            <WalkJoystick side={touch.padSide} onMove={(x, y) => viewer.current?.setStick(x, y)} />
            <button className="campus-tour-icon campus-tour-jump" type="button" aria-label="점프" onClick={() => viewer.current?.jump()}>
              <ArrowUp size={20} aria-hidden="true" />
            </button>
          </> : <div className="campus-tour-pad" role="group" aria-label="지상 이동">
            {movement.map(({ direction, label, Icon }) => (
              <button type="button" key={direction} data-direction={direction} aria-label={label}
                onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); press(direction, true); }}
                onPointerUp={() => press(direction, false)} onPointerCancel={() => press(direction, false)}
                onLostPointerCapture={() => press(direction, false)}
                onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); press(direction, true); } }}
                onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); press(direction, false); } }}
                onBlur={() => press(direction, false)}>
                <Icon size={17} aria-hidden="true" />
              </button>
            ))}
          </div>)}
        </>}
      </div>
      <div className="campus-tour-stops">
        <h2><Landmark size={18} aria-hidden="true" /> 주요 지점</h2>
        <div aria-label="캠퍼스 주요 지점" role="group">
          <button type="button" aria-pressed={stop === entranceView} disabled={failed}
            onClick={() => navigate('aerial', entranceView)}>정문 전경</button>
          {quickStops.map(index => <button key={index} type="button" aria-pressed={stop === index}
            disabled={failed} onClick={() => navigate(mode, index)}>{tourStops[index].label}</button>)}
          <select aria-label="캠퍼스 시설로 이동" value={stop >= 0 ? stop : ''} disabled={failed}
            onChange={event => navigate(mode, Number(event.currentTarget.value))}>
            <option value="" disabled>모든 시설</option>
            {tourStops.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
          </select>
        </div>
      </div>
      <p className="campus-tour-sources"><a href="https://www.dankook.ac.kr/web/kor/campusmap" target="_blank" rel="noreferrer">단국대학교 공식 캠퍼스맵</a>
        <span> · Copernicus Sentinel-2 · </span>
        <a href="https://github.com/meaterick/Wasteoff/blob/main/docs/jukjeon-map.md" target="_blank" rel="noreferrer">지도와 사진 출처</a></p>
    </section>
  );
}
