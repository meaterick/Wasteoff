import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Footprints, Landmark, Maximize, Minimize, Mountain, ScanLine } from 'lucide-react';
import { CampusMap } from '../../src/CampusMap';
import { entranceView, mountCampusTour, tourStops, type TourDirection, type TourMode } from '../../src/market/campusTour';
import './campusTour.css';

const movement = [
  { direction: 'forward', label: '앞으로', Icon: ArrowUp },
  { direction: 'left', label: '왼쪽', Icon: ArrowLeft },
  { direction: 'back', label: '뒤로', Icon: ArrowDown },
  { direction: 'right', label: '오른쪽', Icon: ArrowRight },
] as const;

export default function CampusTourPanel() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const viewer = useRef<ReturnType<typeof mountCampusTour>>();
  const [mode, setMode] = useState<TourMode>('aerial');
  const [stop, setStop] = useState(entranceView);
  const [overview, setOverview] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [failed, setFailed] = useState(false);
  const pose = useCallback(() => viewer.current?.pose(), []);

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
      viewer.current = mountCampusTour(element, shell);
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
  }, []);

  function navigate(next: TourMode, location = stop) {
    const target = next === 'ground' ? Math.max(0, location) : location;
    setMode(next);
    setStop(target);
    setOverview(next === 'aerial' && target === -1);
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

  return (
    <section className="campus-tour" aria-label="운영자용 죽전캠퍼스 3D 체험">
      <div className="campus-tour-viewport" ref={viewport} data-mode={mode}>
        <canvas className="campus-tour-canvas" ref={canvas} tabIndex={failed ? -1 : 0}
          aria-label={mode === 'aerial' ? '죽전캠퍼스 3D 항공 보기. 끌어서 회전하고 휠로 확대합니다.' : '죽전캠퍼스 지상 탐방. WASD로 이동하고 끌어서 시선을 돌립니다.'} />
        {failed ? <div role="alert" className="campus-tour-error">3D 화면을 열 수 없습니다. WebGL을 지원하는 브라우저에서 다시 열어 주세요.</div> : <>
          <div className="campus-tour-tools">
            <div className="campus-tour-modes" role="group" aria-label="체험 시점">
              <button type="button" aria-pressed={mode === 'aerial' && stop === entranceView} onClick={() => navigate('aerial', entranceView)}>
                <Mountain size={17} aria-hidden="true" /> 항공 보기
              </button>
              <button type="button" aria-pressed={mode === 'ground'} onClick={() => navigate('ground')}>
                <Footprints size={17} aria-hidden="true" /> 지상 탐방
              </button>
            </div>
            <button className="campus-tour-icon" type="button" title="전체 캠퍼스 보기" aria-label="전체 캠퍼스 보기"
              aria-pressed={mode === 'aerial' && stop === -1} onClick={() => navigate('aerial', -1)}>
              <ScanLine size={17} aria-hidden="true" />
            </button>
            <button className="campus-tour-icon" type="button" title={fullscreen ? '전체 화면 닫기' : '전체 화면'}
              aria-label={fullscreen ? '전체 화면 닫기' : '전체 화면'} onClick={() => void toggleFullscreen()}>
              {fullscreen ? <Minimize size={17} aria-hidden="true" /> : <Maximize size={17} aria-hidden="true" />}
            </button>
          </div>
          <CampusMap pose={pose} overview={overview} onToggle={() => setOverview(value => !value)} />
          <div className="campus-tour-caption">
            <strong>{stop >= 0 ? tourStops[stop].name : stop === entranceView ? '정문 전경 · 범정관' : '단국대학교 죽전캠퍼스'}</strong>
            <span>{mode === 'aerial' ? '끌어서 회전 · 스크롤 또는 두 손가락으로 확대' : 'WASD로 이동 · Shift로 달리기 · 끌어서 둘러보기'}</span>
          </div>
          {mode === 'ground' && <div className="campus-tour-pad" role="group" aria-label="지상 이동">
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
          </div>}
        </>}
      </div>
      <div className="campus-tour-stops">
        <h2><Landmark size={18} aria-hidden="true" /> 주요 지점</h2>
        <div aria-label="캠퍼스 주요 지점" role="group">
          {tourStops.map(({ name }, index) => <button key={name} type="button" aria-pressed={stop === index}
            disabled={failed} onClick={() => navigate(mode, index)}>{name}</button>)}
        </div>
      </div>
      <p className="campus-tour-sources"><a href="https://www.dankook.ac.kr/web/kor/campusmap" target="_blank" rel="noreferrer">단국대학교 공식 캠퍼스맵</a>
        <span> · Copernicus Sentinel-2 · </span>
        <a href="https://github.com/meaterick/Wasteoff/blob/main/docs/jukjeon-map.md" target="_blank" rel="noreferrer">지도와 사진 출처</a></p>
    </section>
  );
}
