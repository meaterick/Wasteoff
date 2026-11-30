import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BottleWine, ChevronRight, Coins, DoorOpen, Flame, History, Leaf, LogOut, Minus, Package, Plus, ScanLine, ShoppingBasket,
  Snowflake, Store as StoreIcon, Wallet, Wifi, WifiOff,
} from 'lucide-react';
import { policyName, pointsText, won } from '../shared/pricing.ts';
import { api, ApiError, dateLabel, openStream, type Catalog, type Lot, type ParticipantState, type Product, type Receipt } from './api';
import { departments, toItem, type Department, type Destination } from './catalog';
import { EntryCard, MissionList, PolicyNote, TodayDeals, Waiting } from './HomeScreens';
import { LoginScreen } from './LoginScreen';
import type { CameraMode } from './market/view';
import type { ShelfTag } from './market/textures';
import type { OtherShopper, Target } from './market/world';
import { CheckoutDialog, HistoryDialog, ItemDialog, Packaging, ShelfDialog, expiryText } from './ShopDialogs';
import type { Navigation } from './WalkStage';

const WalkStage = lazy(() => import('./WalkStage'));
const departmentIcon: Record<Department, typeof Snowflake> = { drinks: BottleWine, fresh: Snowflake, rescue: Leaf, noodles: Flame, snacks: Package, freezer: Snowflake };

type Panel =
  | { kind: 'shelf'; department: Department }
  | { kind: 'item'; productId: number }
  | { kind: 'checkout'; receipt?: Receipt }
  | { kind: 'history'; receipts?: Receipt[] };

export default function App() {
  const [state, setState] = useState<ParticipantState | null>();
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

  const notify = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(''), 3200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const session = await api<{ loggedIn: boolean }>('GET', '/api/session');
      if (!session.loggedIn) {
        setState(null);
        return;
      }
      const me = await api<ParticipantState>('GET', '/api/me');
      setState(me);
      if (me.mart && me.experiment.period > 0) setCatalog(await api<Catalog>('GET', '/api/catalog'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setState(null);
      else notify(error instanceof Error ? error.message : '상태를 불러오지 못했어요.');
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
    if (target.type === 'item') {
      const product = catalog?.products.find(item => item.sku === target.sku);
      if (product) setPanel({ kind: 'item', productId: product.id });
    } else if (target.id === 'register') {
      setPanel({ kind: 'checkout' });
    } else if (target.id !== 'entrance') {
      setPanel({ kind: 'shelf', department: target.id });
    }
  }, [catalog]);

  const lastPose = useRef<{ x: number; z: number; yaw: number }>();
  const reportPose = useCallback((pose: { x: number; z: number; yaw: number }) => {
    lastPose.current = pose;
    void fetch('/api/presence', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pose) }).catch(() => undefined);
  }, []);

  const inStore = !!state && state.experiment.status === 'running' && state.experiment.dayOpen && state.visitedToday;
  useEffect(() => {
    if (!inStore) return;
    // 멈춰 있어도 다른 참가자 화면에서 사라지지 않도록 위치를 5초마다 다시 알립니다.
    const timer = window.setInterval(() => { if (lastPose.current) reportPose(lastPose.current); }, 5000);
    return () => window.clearInterval(timer);
  }, [inStore, reportPose]);

  if (state === undefined) return <main className="login-screen" id="main"><p role="status" className="loading-copy">불러오는 중…</p></main>;
  if (state === null) return <LoginScreen onSignedIn={next => { setState(next); void refresh(); }} />;

  const { experiment } = state;
  const shopping = experiment.status === 'running' && experiment.dayOpen && !!state.mart;
  const inside = shopping && state.visitedToday && !!catalog;
  const cartCount = state.cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = state.cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const product = panel?.kind === 'item' ? catalog?.products.find(item => item.id === panel.productId) : undefined;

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

  async function enter() {
    await run(async () => {
      const result = await api<{ state: ParticipantState }>('POST', '/api/visit', {});
      setState(result.state);
      setCatalog(await api<Catalog>('GET', '/api/catalog'));
    });
  }

  async function changeCart(lot: Lot, delta: number) {
    await run(async () => {
      const result = await api<{ quantity: number; state: ParticipantState }>('POST', '/api/cart', { lotId: lot.id, delta });
      setState(result.state);
      setCatalog(current => current && {
        ...current,
        products: current.products.map(item => ({ ...item, lots: item.lots.map(entry => entry.id === lot.id ? { ...entry, inMyCart: result.quantity } : entry) })),
      });
    });
  }

  async function pay(pointsToUse: number, key: string) {
    await run(async () => {
      const result = await api<{ receipt: Receipt; state: ParticipantState }>('POST', '/api/checkout', { pointsToUse, idempotencyKey: key });
      setState(result.state);
      setCatalog(await api<Catalog>('GET', '/api/catalog'));
      setPanel({ kind: 'checkout', receipt: result.receipt });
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
    setState(null);
    setCatalog(undefined);
    setPanel(undefined);
  }

  function visit(destination: Destination) {
    setNavigation(previous => ({ destination, sequence: (previous?.sequence ?? 0) + 1 }));
    if (destination === 'register') setPanel({ kind: 'checkout' });
    else if (destination !== 'entrance') setPanel({ kind: 'shelf', department: destination });
  }

  function closePanel() {
    setPanel(undefined);
    requestAnimationFrame(() => stage.current?.querySelector('canvas')?.focus({ preventScroll: true }));
  }

  const names = new Map(catalog?.products.map(item => [item.id, item]));

  return (
    <>
      <a href="#main" className="skip-link">본문으로 건너뛰기</a>
      <header className="masthead">
        <div className="shell masthead-inner">
          <span className="wordmark"><span className="logo-tile"><Leaf size={21} strokeWidth={2.3} aria-hidden="true" /></span><span>Wasteoff<span>.</span></span></span>
          <div className="phase-chip" aria-label="현재 실험 단계">
            {experiment.period > 0
              ? <><strong>{experiment.period}기간</strong><span>{experiment.day}/{experiment.daysPerPeriod}일차 · {dateLabel(experiment.date)}</span></>
              : <span>실험 준비 중</span>}
          </div>
          <div className="masthead-account">
            <span className="participant-name" title="참가자 코드">{state.participant.code}</span>
            <button type="button" className="icon-button" title="구매 내역" aria-label="구매 내역" onClick={() => void openHistory()}><History size={17} /></button>
            <button type="button" className="icon-button" title="로그아웃" aria-label="로그아웃" onClick={() => void logout()}><LogOut size={17} /></button>
          </div>
        </div>
      </header>

      <main className="shell main" id="main">
        <div className="page-head">
          <div>
            <h1>{state.mart?.name ?? 'Wasteoff 가상 마트'}</h1>
            <p>{state.policy ? `이번 기간 혜택: ${policyName[state.policy]}` : '실험이 시작되면 배정된 마트가 열려요.'}
              {!connected && <span className="live-off"><WifiOff size={14} aria-hidden="true" /> 실시간 연결 재시도 중</span>}
              {connected && inside && <span className="live-on"><Wifi size={14} aria-hidden="true" /> 재고 실시간 공유 중</span>}</p>
          </div>
          <div className="status-cards">
            <div className="status-capsule status-capsule--balance"><Wallet size={19} /><span>남은 예산<strong>{won(state.budget.left)}</strong></span></div>
            <div className="status-capsule"><Coins size={18} /><span>사용 가능 포인트<strong>{pointsText(state.points.usable)}</strong>
              {state.points.pending > 0 && <small>내일부터 +{pointsText(state.points.pending)}</small>}</span></div>
          </div>
        </div>

        {!shopping && <Waiting state={state} />}

        {shopping && !inside && (
          <div className="home-grid">
            <div className="home-side">
              <EntryCard state={state} busy={busy} onEnter={() => void enter()} />
              <PolicyNote state={state} />
              {catalog && <TodayDeals catalog={catalog} />}
            </div>
            <div className="home-side">
              <MissionList state={state} catalog={catalog} />
            </div>
          </div>
        )}

        {inside && catalog && (
          <div className="store-layout">
            <section className="viewport" aria-label="3D 마트" ref={stage}>
              <Suspense fallback={<div className="walk-stage scene-unavailable" role="status"><StoreIcon size={26} /> 매장에 입장하는 중…</div>}>
                <WalkStage items={items} tags={tags} others={others} onPose={reportPose} storeName={state.mart?.name ?? '마트'}
                  mode={mode} onMode={setMode} onInspect={inspect} inventory={inventory}
                  carrying={cartCount > 0} clock={`${experiment.period}기간 ${experiment.day}일차 · ${dateLabel(experiment.date)}`}
                  paused={!!panel} navigation={navigation} />
              </Suspense>
            </section>

            <aside className="store-rail" aria-label="매장 안내, 장바구니, 미션">
              <section className="rail-section" aria-labelledby="guide-heading">
                <div className="rail-title"><h2 id="guide-heading">매장 안내</h2>
                  <button type="button" className="icon-button entry-button" title="입구로 이동" aria-label="입구로 이동" onClick={() => visit('entrance')}><DoorOpen size={16} /></button>
                </div>
                <div className="map-buttons">
                  {departments.map(({ id, name }) => {
                    const Icon = departmentIcon[id];
                    const offer = catalog.products.some(item => item.department === id && item.lots.some(lot => lot.discountRate > 0 || lot.pointRate > 0));
                    return <button type="button" key={id} className={offer ? 'map-rescue' : ''} onClick={() => visit(id)}>
                      <Icon size={16} aria-hidden="true" />{name}<ChevronRight size={14} aria-hidden="true" />
                    </button>;
                  })}
                </div>
              </section>

              <section className="rail-section basket-panel" aria-labelledby="basket-heading">
                <div className="rail-title"><ShoppingBasket size={18} aria-hidden="true" /><h2 id="basket-heading">장바구니</h2><span className="count-badge">{cartCount}</span></div>
                {cartCount === 0 ? (
                  <div className="basket-empty"><span className="basket-glyph"><ShoppingBasket size={23} strokeWidth={1.65} /></span>
                    <strong>장바구니가 비어 있어요</strong>
                    <span>담은 상품은 {state.cartHoldMinutes}분 동안 다른 참가자가 가져갈 수 없어요.</span>
                  </div>
                ) : (
                  <ul className="rail-basket">
                    {state.cart.map(line => {
                      const item = names.get(line.productId) as Product | undefined;
                      const lot = item?.lots.find(entry => entry.id === line.lotId);
                      return <li key={line.lotId}>
                        {item && <Packaging product={item} />}
                        <span><strong>{item?.name}</strong><small>{won(line.unitPrice)} × {line.quantity}{lot ? ` · ${expiryText(lot, !item?.perishable)}` : ''}</small></span>
                        <span className="rail-stepper">
                          <button type="button" className="icon-button" aria-label={`${item?.name} 1개 빼기`} disabled={busy} onClick={() => lot && void changeCart(lot, -1)}><Minus size={14} /></button>
                          <button type="button" className="icon-button" aria-label={`${item?.name} 1개 더 담기`} disabled={busy || !lot || lot.available === 0} onClick={() => lot && void changeCart(lot, 1)}><Plus size={14} /></button>
                        </span>
                      </li>;
                    })}
                  </ul>
                )}
                <div className="basket-total"><span>상품 금액</span><strong>{won(cartTotal)}</strong></div>
                <button className="button button-primary button-wide" type="button" onClick={() => visit('register')}>
                  <ScanLine size={18} aria-hidden="true" /> 계산대로 이동
                </button>
              </section>
              <MissionList state={state} catalog={catalog} compact />
            </aside>
          </div>
        )}
        <footer className="footer"><span>WASTEOFF MART</span><span>가상 예산으로 진행하는 연구용 장보기 실험 · 실제 결제 없음</span></footer>
      </main>

      {catalog && panel?.kind === 'shelf' && <ShelfDialog department={panel.department} catalog={catalog} onClose={closePanel}
        onInspect={item => setPanel({ kind: 'item', productId: item.id })} />}
      {product && <ItemDialog product={product} busy={busy} onClose={closePanel} onChange={(lot, delta) => void changeCart(lot, delta)}
        onBack={() => setPanel({ kind: 'shelf', department: toItem(product).department })} />}
      {catalog && panel?.kind === 'checkout' && <CheckoutDialog state={state} catalog={catalog} busy={busy} receipt={panel.receipt}
        onClose={closePanel} onPay={(points, key) => void pay(points, key)} />}
      {panel?.kind === 'history' && <HistoryDialog receipts={panel.receipts} onClose={closePanel} />}
      <span className={'notice' + (notice ? ' notice--shown' : '')} role="status">{notice}</span>
    </>
  );
}
