// 계산대: 실제 마트처럼 상품을 하나씩 바코드로 찍고(삑) → 포인트 사용을 정하고 → 카드를 대면 승인 → 영수증이 출력됩니다.
// 결제는 가상 예산으로만 처리하고, 서버 요청은 카드 승인 단계에서 한 번만 보냅니다(같은 결제 키로 중복 방지).
import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Coins, CreditCard, Minus, ScanBarcode, ShoppingBasket, TriangleAlert, Wifi } from 'lucide-react';
import { checkoutTotals, pointsText, rateText, won } from '../shared/pricing.ts';
import { newKey, type Catalog, type ParticipantState, type Receipt } from './api';
import { Dialog, Packaging, ReceiptPaper } from './ShopDialogs';

type Phase = 'scan' | 'pay' | 'approving' | 'done';

let audio: AudioContext | undefined;
/** 계산대 효과음(바코드 삑, 승인 띵). 소리를 못 내는 브라우저에서는 조용히 넘어갑니다. */
function beep(frequency = 1760, length = .07, volume = .05) {
  try {
    audio ??= new AudioContext();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = frequency;
    gain.gain.value = volume;
    gain.gain.setTargetAtTime(0, audio.currentTime + length * .7, .01);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + length);
  } catch { /* 소리 없이 진행 */ }
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function CheckoutCounter({ state, catalog, busy, receipt, onClose, onPay, onRemove }: {
  state: ParticipantState;
  catalog: Catalog;
  busy: boolean;
  receipt?: Receipt;
  onClose: () => void;
  /** 결제 요청. 성공하면 true(영수증은 receipt로 들어옴) */
  onPay: (pointsToUse: number, key: string) => Promise<boolean>;
  /** 계산 중 상품 하나 빼기(예산이 모자랄 때) */
  onRemove: (lotId: number) => void;
}) {
  const [key] = useState(newKey);
  const products = useMemo(() => new Map(catalog.products.map(product => [product.id, product])), [catalog.products]);
  const lines = state.cart.map(line => ({ ...line, product: products.get(line.productId) }));
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  const [phase, setPhase] = useState<Phase>(receipt ? 'done' : 'scan');
  const [scanned, setScanned] = useState(receipt ? Infinity : 0);
  const [points, setPoints] = useState(0);
  const [step, setStep] = useState('');
  const listRef = useRef<HTMLOListElement>(null);

  // 바코드 찍기: 한 개씩 삑. 많이 담았으면 빠르게 찍습니다.
  useEffect(() => {
    if (phase !== 'scan') return;
    if (scanned >= units) { const timer = setTimeout(() => setPhase('pay'), 200); return () => clearTimeout(timer); }
    // 전체 스캔은 길어도 약 1.5초 안에 끝납니다.
    const timer = setTimeout(() => { beep(); setScanned(count => count + 1); }, scanned === 0 ? 300 : Math.max(60, Math.min(220, 1500 / Math.max(1, units))));
    return () => clearTimeout(timer);
  }, [phase, scanned, units]);
  useEffect(() => { listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }); }, [scanned]);
  useEffect(() => {
    if (receipt && phase !== 'done') { beep(1320, .09, .05); setTimeout(() => beep(1980, .14, .05), 120); setPhase('done'); }
  }, [receipt, phase]);

  // 찍힌 만큼만 화면에 보여 줍니다(줄마다 수량이 하나씩 올라감).
  let left = phase === 'scan' ? scanned : Infinity;
  const shown = lines.map(line => {
    const count = Math.min(line.quantity, Math.max(0, left));
    left -= line.quantity;
    return { ...line, shownQuantity: count };
  }).filter(line => line.shownQuantity > 0);
  const shownTotals = checkoutTotals(shown.map(line => ({ ...line, quantity: line.shownQuantity })), 0);

  const base = checkoutTotals(lines, 0);
  const limit = Math.min(state.points.usable, base.netTotal);
  const used = Math.min(points, limit);
  const totals = checkoutTotals(lines, used);
  const overBudget = totals.cashPaid > state.budget.left;

  // Enter로 결제(카드 대기)하고, 결제 뒤에는 Enter로 장보기로 돌아갑니다.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      if (phase === 'scan') setScanned(units);
      else if (phase === 'pay') void tap();
      else if (phase === 'done') onClose();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  async function tap() {
    if (phase !== 'pay' || overBudget || busy) return;
    setPhase('approving');
    beep(1200, .05, .04);
    setStep('IC 카드 읽는 중…');
    await wait(350);
    setStep('승인 요청 중…');
    await wait(350);
    const ok = await onPay(used, key);
    if (!ok) { setPhase('pay'); setStep(''); }
  }

  if (lines.length === 0 && !receipt) return (
    <Dialog title="계산대" detail="실제 돈은 쓰이지 않아요" onClose={onClose}>
      <div className="pos-empty"><ShoppingBasket aria-hidden="true" /><p>장바구니가 비어 있어요. 진열대에서 상품을 담아 와 주세요.</p>
        <button type="button" className="btn btn-primary" onClick={onClose}>장보기 계속</button></div>
    </Dialog>
  );

  if (phase === 'done' && receipt) return (
    <Dialog title="결제 완료" detail="영수증은 구매 내역에서 다시 볼 수 있어요" onClose={onClose} wide>
      <div className="pos-done">
        <div className="pos-printer"><div className="pos-slot" aria-hidden="true" /><div className="pos-paper"><ReceiptPaper receipt={receipt} /></div></div>
        <div className="pos-done-side">
          <div className="pos-approved"><CheckCircle2 aria-hidden="true" /><strong>승인 완료</strong><span>{won(receipt.cashPaid)} · 가상 체크카드</span></div>
          {receipt.pointsUsed > 0 && <p className="muted">포인트 {pointsText(receipt.pointsUsed)} 사용</p>}
          {receipt.pointsEarned > 0 && <div className="banner"><Coins aria-hidden="true" /><p><strong>+{pointsText(receipt.pointsEarned)}</strong> 적립 · {receipt.usableFromDay <= receipt.day ? '다음 결제부터 바로 사용' : `${receipt.usableFromDay}일차부터 사용`}</p></div>}
          <p className="muted">남은 예산 <strong className="tabular">{won(state.budget.left)}</strong></p>
          <button type="button" className="btn btn-primary btn-block btn-large" onClick={onClose}><ShoppingBasket /> 영수증 받고 장보기 계속</button>
        </div>
      </div>
    </Dialog>
  );

  return (
    <Dialog title="계산대" detail="직원이 상품을 찍으면 카드를 대 주세요. 실제 돈은 쓰이지 않아요." onClose={onClose} wide>
      <div className="pos">
        <section className="pos-screen" aria-label="계산대 화면" aria-live="polite">
          <header className="pos-head"><span>WASTEOFF MART · POS 02</span><span>{phase === 'scan' ? <><ScanBarcode size={14} aria-hidden="true" /> 스캔 중 {Math.min(scanned, units)}/{units}</> : `${units}개`}</span></header>
          <ol className="pos-lines" ref={listRef}>
            {shown.map(line => <li key={line.lotId}>
              {line.product ? <Packaging product={line.product} className="pos-pack" /> : <span />}
              <span className="pos-name"><b>{line.product?.name}</b>
                <small>{won(line.unitPrice)} × {line.shownQuantity}
                  {line.discountRate > 0 && <em className="pos-tag pos-tag--discount">임박 할인 {rateText(line.discountRate)} <s>{won(line.listPrice)}</s></em>}
                  {line.pointRate > 0 && <em className="pos-tag pos-tag--points">적립 {rateText(line.pointRate)}</em>}
                </small></span>
              <b className="tabular">{won(line.unitPrice * line.shownQuantity)}</b>
              {phase === 'pay' && <button type="button" className="pos-void" aria-label={`${line.product?.name} 1개 빼기`} disabled={busy} onClick={() => onRemove(line.lotId)}><Minus size={14} /></button>}
            </li>)}
          </ol>
          <footer className="pos-sum">
            {shownTotals.discountTotal > 0 && <span>임박 할인 −{won(shownTotals.discountTotal)}</span>}
            <strong><small>합계</small> <span className="tabular">{won(shownTotals.netTotal)}</span></strong>
          </footer>
          {phase === 'scan' && <button type="button" className="pos-skip" onClick={() => setScanned(units)}>바로 계산</button>}
        </section>

        <section className={'pos-pay' + (phase === 'scan' ? ' pos-pay--wait' : '')} aria-label="결제">
          <div className="pos-due"><small>받을 금액</small><b className="tabular">{won(phase === 'scan' ? shownTotals.netTotal : totals.cashPaid)}</b>
            {used > 0 && <span>포인트 {pointsText(used)} 사용</span>}</div>

          <div className="pos-points">
            <span>포인트 사용 <small>보유 {pointsText(state.points.usable)}{state.points.pending > 0 ? ` · 내일부터 +${pointsText(state.points.pending)}` : ''}</small></span>
            <div className="segmented">
              <button type="button" aria-pressed={used === 0} disabled={phase !== 'pay'} onClick={() => setPoints(0)}>안 씀</button>
              <button type="button" aria-pressed={limit > 0 && used === limit} disabled={phase !== 'pay' || limit === 0} onClick={() => setPoints(limit)}>모두 {limit > 0 ? pointsText(limit) : ''}</button>
            </div>
            {limit > 0 && <input type="range" aria-label="사용할 포인트" min={0} max={limit} step={10} value={used} disabled={phase !== 'pay'} onChange={event => setPoints(Number(event.target.value))} />}
          </div>

          {totals.pointsEarnedRaw > 0 && phase !== 'scan' && <p className="pos-note"><Coins size={14} aria-hidden="true" /> 이번 결제로 {pointsText(totals.pointsEarnedRaw)} 적립 예정({state.experiment.pointsUsableNow ? '다음 결제부터 사용' : '다음 날부터 사용'})</p>}
          {overBudget && phase === 'pay' && <div className="banner banner--error" role="alert"><TriangleAlert aria-hidden="true" /><p>잔액이 {won(totals.cashPaid - state.budget.left)} 모자라요. 왼쪽에서 상품을 빼거나 포인트를 써 주세요.</p></div>}

          <button type="button" className={'pos-card' + (phase === 'approving' ? ' pos-card--reading' : '')} disabled={phase !== 'pay' || overBudget || busy} onClick={() => void tap()}>
            <span className="pos-card-face">
              <span className="pos-card-chip" aria-hidden="true" />
              <Wifi className="pos-card-nfc" size={18} aria-hidden="true" />
              <span className="pos-card-name">WASTEOFF 가상 체크카드</span>
              <span className="pos-card-balance">잔액 <b className="tabular">{won(state.budget.left)}</b></span>
            </span>
            <span className="pos-card-action"><CreditCard size={18} aria-hidden="true" />
              {phase === 'scan' ? '상품을 찍는 중이에요' : phase === 'approving' ? step : overBudget ? '잔액이 모자라요' : <>카드를 대서 결제 <kbd className="pick-kbd">Enter</kbd></>}</span>
          </button>
        </section>
      </div>
    </Dialog>
  );
}
