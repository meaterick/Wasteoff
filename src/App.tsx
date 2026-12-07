import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, BottleWine, CalendarDays, Coins, DoorOpen, Flame, History, Home, KeyRound, Leaf, ListChecks, LogOut, Minus, Package, Plus, ShoppingBasket,
  MapPin, Snowflake, Store as StoreIcon, Wallet, WifiOff, X,
} from 'lucide-react';
import { policyName, pointsText, won } from '../shared/pricing.ts';
import { api, ApiError, dateLabel, openStream, shortDate, type Catalog, type Lot, type OpenExperiment, type ParticipantState, type Product, type Receipt } from './api';
import { ExperimentChooser } from './ExperimentChooser';
import { Timeline } from './Timeline';
import { departments, toItem, type Department, type Destination } from './catalog';
import { DayStrip, EntryCard, PolicyBanner, SoloClock, SoloGate, Stat, TodayDeals, Waiting } from './HomeScreens';
import { Participate } from './Participate';
import type { CameraMode } from './market/view';
import type { ShelfTag } from './market/textures';
import type { OtherShopper, Target } from './market/world';
import { CheckoutCounter } from './Checkout';
import { Done } from './Done';
import { HistoryDialog, Packaging, expiryText, incentiveText } from './ShopDialogs';
import { ThemeToggle } from './ThemeToggle';
import { MarketBrand, ParticipantFrame } from './ParticipantFrame';
import { Minimap } from './Minimap';
import type { Navigation, ShelfChoice } from './WalkStage';

const WalkStage = lazy(() => import('./WalkStage'));
const departmentIcon: Record<Department, typeof Snowflake> = { drinks: BottleWine, fresh: Snowflake, rescue: Leaf, noodles: Flame, snacks: Package, freezer: Snowflake };

type Panel =
  | { kind: 'checkout'; receipt?: Receipt }
  | { kind: 'history'; receipts?: Receipt[] };

// 나가기를 눌렀는지(이 탭에서만 기억). 새로고침해도 곧바로 다시 들어가지 않게 합니다.
const LEFT_KEY = 'wo_left';
function readLeft() {
  try { return sessionStorage.getItem(LEFT_KEY) === '1'; } catch { return false; }
}

export default function App() {
  const [state, setState] = useState<ParticipantState | null>();
  const [left, setLeft] = useState(readLeft);
  function markLeft(value: boolean) {
    setLeft(value);
    try { if (value) sessionStorage.setItem(LEFT_KEY, '1'); else sessionStorage.removeItem(LEFT_KEY); } catch { /* 저장 못 해도 이 화면에서는 동작 */ }
  }
  const [choosing, setChoosing] = useState<OpenExperiment[]>();
  const [loadError, setLoadError] = useState('');
  const [sheet, setSheet] = useState<'cart' | 'go'>();
  const [catalog, setCatalog] = useState<Catalog>();
  const [panel, setPanel] = useState<Panel>();
  const [mode, setMode] = useState<CameraMode>('first');
  const [navigation, setNavigation] = useState<Navigation>();
  const [others, setOthers] = useState<OtherShopper[]>([]);
  const [connected, setConnected] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const timer = useRef<number>();
  const stage = useRef<HTMLElement>(null);
  const cartButton = useRef<HTMLButtonElement>(null);
  const goButton = useRef<HTMLButtonElement>(null);
  const sheetClose = useRef<HTMLButtonElement>(null);

  function closeSheet() {
    setSheet(undefined);
    (sheet === 'cart' ? cartButton : goButton).current?.focus();
  }

  useEffect(() => {
    if (!sheet) return;
    sheetClose.current?.focus({ preventScroll: true });
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') closeSheet();
    }
    addEventListener('keydown', onEscape);
    return () => removeEventListener('keydown', onEscape);
  }, [sheet]);

  const notify = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(''), 3200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const session = await api<{ loggedIn: boolean; chosen: boolean }>('GET', '/api/session');
      if (!session.loggedIn) {
        setState(null);
        return;
      }
      if (!session.chosen) {
        setChoosing(await api<OpenExperiment[]>('GET', '/api/experiments'));
        return;
      }
      setChoosing(undefined);
      const me = await api<ParticipantState>('GET', '/api/me');
      setState(me);
      setLoadError('');
      if (me.mart && me.experiment.period > 0) setCatalog(await api<Catalog>('GET', '/api/catalog'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setState(null);
      else if (error instanceof ApiError && error.status === 409 && /실험을 골라/.test(error.message)) {
        setChoosing(await api<OpenExperiment[]>('GET', '/api/experiments').catch(() => []));
      } else {
        // 첫 화면을 못 불러오면 '불러오는 중'에 멈추지 않고 이유와 다시 시도 버튼을 보여 줍니다.
        const message = error instanceof Error ? error.message : '상태를 불러오지 못했어요.';
        setLoadError(message);
        notify(message);
      }
    }
  }, [notify]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const signedIn = !!state;
  useEffect(() => {
    if (!signedIn) return;
    return openStream('/api/stream', {
      stock: data => setCatalog(current => current && {
        ...current,
        products: current.products.map(product => ({
          ...product,
          lots: product.lots.map(lot => {
            const live = data.lots[lot.id];
            return live ? { ...lot, onHand: live.onHand, available: live.available } : lot;
          }),
        })),
      }),
      day: () => { setPanel(undefined); void refresh(); },
      presence: setOthers,
      status: setConnected,
    });
  }, [signedIn, refresh]);

  const productsKey = catalog?.products.map(product => product.sku).join(',') ?? '';
  // 진열 구성은 상품 목록이 바뀔 때만 다시 만듭니다(재고 변화는 inventory로 전달).
  const items = useMemo(() => catalog?.products.map(toItem) ?? [], [productsKey]);
  const inventory = useMemo(() => Object.fromEntries((catalog?.products ?? []).map(product =>
    [product.sku, product.lots.reduce((sum, lot) => sum + lot.available, 0)])), [catalog]);
  const tags = useMemo(() => Object.fromEntries((catalog?.products ?? []).map(product => {
    const discount = Math.max(0, ...product.lots.map(lot => lot.discountRate));
    const points = Math.max(0, ...product.lots.map(lot => lot.pointRate));
    const tag: ShelfTag | undefined = discount > 0 ? { kind: 'discount', rate: discount } : points > 0 ? { kind: 'points', rate: points } : undefined;
    return [product.sku, tag];
  })), [catalog]);

  const inspect = useCallback((target: Target) => {
    if (target.type === 'area' && target.id === 'register') {
      setPanel({ kind: 'checkout' });
    }
    // 진열대 전체를 겨눴을 때는 창을 띄우지 않습니다(상품을 겨눠 E/Q로 바로 집기).
  }, [catalog]);

  const lastPose = useRef<{ x: number; z: number; yaw: number }>();
  const readPose = useCallback(() => lastPose.current, []);
  const sharedMart = !state?.solo;
  const reportPose = useCallback((pose: { x: number; z: number; yaw: number }) => {
    lastPose.current = pose;
    if (!sharedMart) return;
    void fetch('/api/presence', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pose) }).catch(() => undefined);
  }, [sharedMart]);

  // 개인 진행은 같은 마트에 다른 참가자가 없어 위치를 보낼 필요가 없습니다(요청 수 절약).
  const inStore = !!state && !state.solo && state.experiment.status === 'running' && state.experiment.dayOpen && state.visitedToday;
  useEffect(() => {
    if (!inStore) return;
    // 멈춰 있어도 다른 참가자 화면에서 사라지지 않도록 위치를 5초마다 다시 알립니다.
    const timer = window.setInterval(() => { if (lastPose.current) reportPose(lastPose.current); }, 5000);
    return () => window.clearInterval(timer);
  }, [inStore, reportPose]);

  // 개인 진행: 10초마다 시간을 반영하고, 날이 바뀌면 진열을 새로 불러옵니다.
  const soloRunning = !!state?.solo?.started && state.experiment.status === 'running';
  const dayKey = state ? `${state.experiment.status}:${state.experiment.period}:${state.experiment.day}` : '';
  const lastDayKey = useRef(dayKey);
  useEffect(() => {
    if (lastDayKey.current !== dayKey) {
      lastDayKey.current = dayKey;
      setPanel(undefined);
      setSheet(undefined);
      if (state?.mart && state.experiment.period > 0) void api<Catalog>('GET', '/api/catalog').then(setCatalog).catch(() => undefined);
    }
  }, [dayKey]);
  useEffect(() => {
    if (!soloRunning) return;
    const beat = () => {
      if (!document.hidden) void api<ParticipantState>('POST', '/api/clock', { action: 'tick' }).then(setState).catch(() => undefined);
    };
    const timer = window.setInterval(beat, 10_000);
    const due = state?.solo?.remainingMs;
    const soon = due !== null && due !== undefined ? window.setTimeout(beat, due + 300) : undefined;
    document.addEventListener('visibilitychange', beat);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(soon);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [soloRunning, state?.solo?.remainingMs, state?.experiment.day]);

  if (choosing) return <ExperimentChooser experiments={choosing}
    onEnter={async id => { const next = await api<ParticipantState>('POST', '/api/enter', { experimentId: id }); setCatalog(undefined); setChoosing(undefined); setState(next); void refresh(); }}
    onLogout={() => void api('POST', '/api/logout', {}).finally(() => { markLeft(true); setChoosing(undefined); setState(null); })} />;
  if (state === undefined && loadError) return (
    <ParticipantFrame>
      <section className="participant-intro" role="alert">
        <h1>화면을 불러오지 못했어요</h1>
        <p className="muted">{loadError}</p>
        <button type="button" className="btn btn-primary btn-block" onClick={() => { setLoadError(''); void refresh(); }}>다시 시도</button>
        <button type="button" className="btn btn-outline btn-block" onClick={() => void api('POST', '/api/logout', {}).finally(() => { markLeft(true); setLoadError(''); setState(null); })}>처음 화면으로</button>
      </section>
    </ParticipantFrame>
  );
  if (state === undefined) return <ParticipantFrame><p role="status" className="loading">불러오는 중…</p></ParticipantFrame>;
  if (state === null) return <Participate auto={!left} onJoined={next => {
    markLeft(false);
    setState(next);
    // 기간이 열려 있으면 바로 장보기 시계를 시작합니다(시작 버튼 한 번 줄이기).
    if (next.solo?.canStart) void api<ParticipantState>('POST', '/api/clock', { action: 'start' }).then(setState).finally(() => void refresh());
    else void refresh();
  }} />;
  // 장보기를 마치면 인사와 내 일주일 장보기 요약을 보여 줍니다(설문·완료 코드 없음).
  if (state.experiment.status === 'completed') return <Done state={state} onLeave={() => void logout()} />;

  const { experiment } = state;
  const shopping = experiment.status === 'running' && experiment.dayOpen && !!state.mart;
  const cartCount = state.cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = state.cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);

  async function run<T>(work: () => Promise<T>) {
    if (busy) return undefined;
    setBusy(true);
    try {
      return await work();
    } catch (error) {
      notify(error instanceof Error ? error.message : '요청을 처리하지 못했어요.');
      if (error instanceof ApiError && error.status === 409) void refresh();
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function enter(direct = false) {
    await run(async () => {
      const result = await api<{ state: ParticipantState }>('POST', '/api/visit', {});
      setState(result.state);
      setCatalog(await api<Catalog>('GET', '/api/catalog'));
      if (direct) setNavigation(previous => ({ destination: 'entrance', sequence: (previous?.sequence ?? 0) + 1 }));
    });
  }

  // 진열대에서 바로 집기: 앞쪽 = 유통기한이 가장 가까운 묶음, 뒤쪽 = 가장 먼 묶음(실제 진열처럼)
  function shelfLots(sku: string) {
    const product = catalog?.products.find(item => item.sku === sku);
    const lots = (product?.lots ?? []).filter(lot => lot.available > 0).sort((a, b) => a.expiryDay - b.expiryDay);
    return { product, front: lots[0], back: lots.length > 1 && lots[lots.length - 1].expiryDay !== lots[0].expiryDay ? lots[lots.length - 1] : undefined };
  }
  function shelfChoice(product: Product, lot: Lot): ShelfChoice {
    return {
      price: won(lot.unitPrice),
      expiry: product.perishable ? `${shortDate(lot.expiryDate)}까지` : undefined,
      benefit: incentiveText(lot) || undefined,
    };
  }
  function describe(sku: string) {
    const { product, front, back } = shelfLots(sku);
    return { front: product && front ? shelfChoice(product, front) : undefined, back: product && back ? shelfChoice(product, back) : undefined };
  }
  function pick(sku: string, where: 'front' | 'back') {
    const { product, front, back } = shelfLots(sku);
    const lot = where === 'back' ? back ?? front : front;
    if (!product || !lot) { notify('다 팔렸어요.'); return; }
    void changeCart(lot, 1).then(ok => ok && notify(`${product.name} · 장바구니에 담았어요`));
  }

  async function changeCart(lot: Lot, delta: number) {
    return (await run(async () => {
      const result = await api<{ quantity: number; state: ParticipantState }>('POST', '/api/cart', { lotId: lot.id, delta });
      setState(result.state);
      setCatalog(current => current && {
        ...current,
        // 내가 담은 만큼 진열 수량도 바로 줄입니다(다음에 집을 묶음을 바로 고르기 위해).
        products: current.products.map(item => ({ ...item, lots: item.lots.map(entry => entry.id === lot.id ? { ...entry, inMyCart: result.quantity, available: Math.max(0, entry.available - (result.quantity - entry.inMyCart)) } : entry) })),
      });
      return true;
    })) === true;
  }

  async function pay(pointsToUse: number, key: string) {
    const ok = await run(async () => {
      const result = await api<{ receipt: Receipt; state: ParticipantState }>('POST', '/api/checkout', { pointsToUse, idempotencyKey: key });
      setState(result.state);
      setPanel({ kind: 'checkout', receipt: result.receipt });
      setCatalog(await api<Catalog>('GET', '/api/catalog'));
      return true;
    });
    return ok === true;
  }

  async function clockAction(action: string, speed?: number) {
    await run(async () => {
      setState(await api<ParticipantState>('POST', '/api/clock', { action, speed }));
    });
  }

  async function openHistory() {
    setPanel({ kind: 'history' });
    try {
      const receipts = await api<Receipt[]>('GET', '/api/orders');
      setPanel(current => current?.kind === 'history' ? { kind: 'history', receipts } : current);
    } catch (error) {
      notify(error instanceof Error ? error.message : '구매 내역을 불러오지 못했어요.');
    }
  }

  async function logout() {
    await api('POST', '/api/logout', {}).catch(() => undefined);
    markLeft(true);
    setState(null);
    setCatalog(undefined);
    setPanel(undefined);
    setSheet(undefined);
  }

  function visit(destination: Destination) {
    setNavigation(previous => ({ destination, sequence: (previous?.sequence ?? 0) + 1 }));
    if (destination === 'register') setPanel({ kind: 'checkout' });
  }

  function closePanel() {
    setPanel(undefined);
    requestAnimationFrame(() => stage.current?.querySelector('canvas')?.focus({ preventScroll: true }));
  }

  const names = new Map(catalog?.products.map(item => [item.id, item]));

  const dialogs = (
    <>
      {catalog && panel?.kind === 'checkout' && <CheckoutCounter state={state} catalog={catalog} busy={busy} receipt={panel.receipt}
        onClose={closePanel} onPay={pay} onRemove={lotId => {
          const lot = catalog.products.flatMap(item => item.lots).find(entry => entry.id === lotId);
          if (lot) void changeCart(lot, -1);
        }} />}
      {panel?.kind === 'history' && <HistoryDialog receipts={panel.receipts} onClose={closePanel} />}
      <div className={'snackbar' + (notice ? ' snackbar--shown' : '')} role="status" aria-live="polite">{notice}</div>
    </>
  );

  const cartList = cartCount === 0 ? (
    <div className="cart-empty"><ShoppingBasket size={28} aria-hidden="true" /><strong>장바구니가 비어 있어요</strong>
      <span>진열대의 상품을 바라보고 화면에 나오는 집기 버튼을 눌러요.</span></div>
  ) : (
    <ul className="list cart-list">
      {state.cart.map(line => {
        const item = names.get(line.productId) as Product | undefined;
        const lot = item?.lots.find(entry => entry.id === line.lotId);
        return <li key={line.lotId} className="list-item">
          {item ? <Packaging product={item} /> : <span />}
          <span><strong>{item?.name}</strong><small>{won(line.unitPrice)} × {line.quantity}{lot ? ` · ${expiryText(lot, !item?.perishable)}` : ''}</small></span>
          <span className="qty">
            <button type="button" className="icon-btn icon-btn--small" aria-label={`${item?.name} 1개 빼기`} disabled={busy} onClick={() => lot && void changeCart(lot, -1)}><Minus /></button>
            <output>{line.quantity}</output>
            <button type="button" className="icon-btn icon-btn--small qty-add" aria-label={`${item?.name} 1개 더 담기`} disabled={busy || !lot || lot.available === 0} onClick={() => lot && void changeCart(lot, 1)}><Plus /></button>
          </span>
        </li>;
      })}
    </ul>
  );

  // 영업 중이면 참가자 화면 전체를 3D 매장으로 쓰고, 실험에 필요한 정보와 조작을 그 위에 띄웁니다.
  if (shopping && catalog) {
    const entered = state.visitedToday;
    return (
      <div className={'immersive' + (entered ? '' : ' immersive--outside')}>
        <a href="#main" className="skip-link">본문으로 건너뛰기</a>
        <main className="immersive-stage" id="main" ref={stage} aria-label="3D 마트">
          <Suspense fallback={<div className="walk-stage scene-unavailable" role="status"><StoreIcon size={26} /> 매장에 입장하는 중…</div>}>
            <WalkStage items={items} tags={tags} others={others} onPose={reportPose} storeName={state.mart?.name ?? '마트'}
              mode={mode} onMode={setMode} onInspect={inspect} inventory={inventory}
              carrying={cartCount > 0} clock={`${(experiment.periods ?? 2) > 1 ? `${experiment.period}기간 ` : ''}${experiment.day}일차 · ${dateLabel(experiment.date)}`}
              paused={!!panel} overlayOpen={!!sheet} onShopShortcut={setSheet} navigation={navigation} immersive
              outside={!entered} onEnterStore={() => { if (!busy) void enter(); }}
              onQuickEnter={() => void enter(true)} busy={busy} onPick={pick} describe={describe}
              hud={{ budget: won(state.budget.left), points: pointsText(state.points.usable), cartCount, cartTotal: won(cartTotal) }}
              menuExtra={<>
                <button type="button" onClick={() => void openHistory()}><History size={16} /> 구매 내역</button>
                <button type="button" onClick={() => void api<OpenExperiment[]>('GET', '/api/experiments').then(setChoosing)}><ListChecks size={16} /> 실험 목록</button>
                <button type="button" onClick={() => void logout()}><LogOut size={16} /> 나가기</button>
                <a href="/operator" className="imm-menu-link"><KeyRound size={16} /> 운영자 로그인</a>
              </>} />
          </Suspense>
        </main>

        <div className="imm-brand"><MarketBrand /></div>

        <Timeline state={state} busy={busy} onAction={clockAction} />

        {entered && <>
          {sheet && <button className="imm-sheet-backdrop" type="button" tabIndex={-1} aria-label="패널 닫기" onClick={closeSheet} />}
          <div className="imm-dock">
            <div className="imm-pop-wrap">
              <button type="button" ref={goButton} className="imm-chip" aria-keyshortcuts="M" aria-expanded={sheet === 'go'} aria-controls={sheet === 'go' ? 'market-go' : undefined}
                onClick={() => setSheet(sheet === 'go' ? undefined : 'go')}>
                <MapPin size={18} aria-hidden="true" /> <span>이동</span><kbd aria-hidden="true">M</kbd>
              </button>
              {sheet === 'go' && <section id="market-go" className="imm-pop imm-go" aria-labelledby="go-title">
                <div className="imm-pop-head"><h2 id="go-title">매장 이동</h2>
                  <button type="button" ref={sheetClose} className="imm-icon" aria-label="이동 닫기" onClick={closeSheet}><X /></button></div>
                <div className="imm-go-overview">
                  <figure><Minimap pose={readPose} size={116} /><figcaption>내 위치</figcaption></figure>
                  <div className="imm-go-links">
                    <button type="button" onClick={() => { closeSheet(); visit('entrance'); }}><DoorOpen size={18} aria-hidden="true" />입구</button>
                    <button type="button" onClick={() => { closeSheet(); visit('register'); }}><Wallet size={18} aria-hidden="true" />계산대</button>
                  </div>
                </div>
                <div className="imm-go-list">
                  {departments.map(({ id, name }) => {
                    const Icon = departmentIcon[id];
                    const offer = catalog.products.some(item => item.department === id && item.lots.some(lot => (lot.discountRate > 0 || lot.pointRate > 0) && lot.available > 0));
                    return <button key={id} type="button" onClick={() => { closeSheet(); visit(id); }}><Icon size={18} aria-hidden="true" /><span>{name}</span>{offer && <span className="imm-offer">혜택</span>}</button>;
                  })}
                </div>
              </section>}
            </div>

            <div className="imm-money" aria-label="예산과 포인트">
              <span><small>남은 예산</small><b className="tabular">{won(state.budget.left)}</b></span>
              <span><small>포인트</small><b className="tabular">{pointsText(state.points.usable)}</b>{state.points.pending > 0 && <small>+{pointsText(state.points.pending)} 내일</small>}</span>
            </div>

            <div className="imm-pop-wrap">
              <button type="button" ref={cartButton} className="imm-cart-button" aria-keyshortcuts="B" aria-expanded={sheet === 'cart'} aria-controls={sheet === 'cart' ? 'market-cart' : undefined}
                aria-label={`장바구니 ${cartCount}개 · ${won(cartTotal)}`} onClick={() => setSheet(sheet === 'cart' ? undefined : 'cart')}>
                <ShoppingBasket size={20} aria-hidden="true" /><span><span>장바구니 <b>{cartCount}</b></span><strong className="tabular">{won(cartTotal)}</strong></span><kbd aria-hidden="true">B</kbd>
              </button>
              {sheet === 'cart' && <section id="market-cart" className="imm-pop imm-pop--right" aria-labelledby="cart-title">
                <div className="imm-pop-head"><h2 id="cart-title">장바구니 <small>{cartCount}개</small></h2>
                  <button type="button" ref={sheetClose} className="imm-icon" aria-label="장바구니 닫기" onClick={closeSheet}><X /></button></div>
                {cartList}
                <div className="imm-cart-foot">
                  <div><span>상품 금액</span><strong className="tabular">{won(cartTotal)}</strong></div>
                  <button className="btn btn-primary btn-block" type="button" disabled={cartCount === 0} onClick={() => { closeSheet(); visit('register'); }}>계산대로 가서 결제 <ArrowRight size={16} aria-hidden="true" /></button>
                </div>
              </section>}
            </div>
          </div>
        </>}

        {(!connected || state.preview) && <div className="imm-status">
          {!connected && <span role="status"><WifiOff size={14} aria-hidden="true" /> 재연결 중</span>}
          {state.preview && <span>운영자 테스트 · 결과에서 제외</span>}
        </div>}

        {!entered && <section className="imm-home" aria-label="오늘의 출발">
          <span className="imm-home-icon"><Home size={19} aria-hidden="true" /></span>
          <div><h2>캠퍼스 앞, 우리 집</h2><p>길 건너 마트에서 장을 보거나 죽전캠퍼스를 둘러보세요.</p></div>
          <button type="button" className="btn btn-primary" disabled={busy}
            onClick={() => void enter(true)}>마트로 바로 가기 <ArrowRight size={16} aria-hidden="true" /></button>
        </section>}

        {dialogs}
      </div>
    );
  }

  return (
    <>
      <a href="#main" className="skip-link">본문으로 건너뛰기</a>
      <header className="appbar">
        <div className="appbar-inner">
          <MarketBrand />
          {experiment.period > 0 && <span className="chip chip--outline appbar-phase"><CalendarDays aria-hidden="true" />{(experiment.periods ?? 2) > 1 ? `${experiment.period}기간 · ` : ''}{experiment.day}/{experiment.daysPerPeriod}일차 · {dateLabel(experiment.date)}</span>}
          <span className="appbar-spacer" />
          <div className="appbar-actions">
            <button type="button" className="btn btn-text" onClick={() => void api<OpenExperiment[]>('GET', '/api/experiments').then(setChoosing)}>실험 목록</button>
            <a className="btn btn-text" href="/operator"><KeyRound size={16} aria-hidden="true" /> 운영자</a>
            <ThemeToggle />
            <button type="button" className="icon-btn" title="구매 내역" aria-label="구매 내역" onClick={() => void openHistory()}><History /></button>
            <span className="account-chip" title="참가자 코드"><span className="avatar" aria-hidden="true">{state.participant.code.slice(0, 1)}</span><span>{state.participant.code}</span></span>
            <button type="button" className="icon-btn" title="나가기" aria-label="나가기" onClick={() => void logout()}><LogOut /></button>
          </div>
        </div>
      </header>

      <main className="page" id="main">
        <div className="page-header">
          <div className="page-heading">
            {state.preview && <span className="chip chip--warning chip--small">운영자 테스트 · 결과에서 제외</span>}
            <h1>{state.mart?.name ?? 'Wasteoff 가상 마트'}</h1>
            <p className="page-sub">
              {state.policy ? `혜택: ${policyName[state.policy]}` : state.solo ? '내 속도로 진행하는 가상 마트예요.' : '실험이 시작되면 배정된 마트가 열려요.'}
              {!connected && <span className="chip chip--warning chip--small"><WifiOff aria-hidden="true" /> 실시간 연결 재시도 중</span>}
            </p>
          </div>
          <div className="stat-row">
            <Stat icon={Wallet} label="남은 예산" value={won(state.budget.left)} sub={`기간 예산 ${won(state.budget.total)}`} />
            <Stat icon={Coins} label="포인트" value={pointsText(state.points.usable)}
              sub={state.points.pending > 0 ? `지금 사용 가능 · 다음부터 +${pointsText(state.points.pending)}` : '지금 사용 가능'} />
          </div>
        </div>

        {experiment.period > 0 && <DayStrip state={state} />}
        {state.solo && <SoloClock state={state} busy={busy} onAction={(action, speed) => void clockAction(action, speed)} />}

        {!shopping && (state.solo ? <SoloGate state={state} busy={busy} onAction={action => void clockAction(action)} /> : <Waiting state={state} />)}

        {shopping && (
          <div className="home-grid">
            <div className="column">
              <EntryCard state={state} busy={busy} onEnter={() => void enter()} />
              <PolicyBanner state={state} />
              {catalog && <TodayDeals catalog={catalog} solo={!!state.solo} />}
            </div>
          </div>
        )}

        <footer className="page-footer"><span>Wasteoff 가상 마트</span><span>가상 예산으로 진행하는 연구용 장보기 실험 · 실제 결제 없음</span></footer>
      </main>

      {dialogs}
    </>
  );
}
