import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, Coins, Info, Minus, Plus, ReceiptText, ShoppingBasket, TriangleAlert, X } from 'lucide-react';
import { checkoutTotals, pointsText, rateText, won } from '../shared/pricing.ts';
import labels from './assets/package-labels.webp';
import { departments, type Department } from './catalog';
import { newKey, shortDate, type Catalog, type Lot, type ParticipantState, type Product, type Receipt } from './api';

export function Packaging({ product, className = '' }: { product: Pick<Product, 'art' | 'color' | 'label'>; className?: string }) {
  const style = {
    '--food': product.color,
    backgroundImage: product.art >= 0 ? `url("${labels}")` : undefined,
    backgroundPosition: product.art >= 0 ? `${product.art % 4 / 3 * 100}% ${Math.floor(product.art / 4) * 50}%` : undefined,
  } as CSSProperties;
  return <span className={'packaging ' + className} style={style} aria-hidden="true">{product.art < 0 && product.label}</span>;
}

export function Dialog({ title, detail, onClose, children, wide = false, back }: {
  title: string;
  detail?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  back?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={ref} className={'dialog' + (wide ? ' dialog--wide' : '')} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.currentTarget === event.target) onClose(); }}>
      <div className="dialog-frame">
        <div className="dialog-head">
          {back && <button type="button" className="icon-btn" aria-label="이전 화면으로" onClick={back}><ArrowLeft /></button>}
          <div><h2 id={heading}>{title}</h2>{detail && <p>{detail}</p>}</div>
          <button type="button" className="icon-btn dialog-close" aria-label="닫기" onClick={onClose}><X /></button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}

/** 할인과 적립은 같은 모양의 칩으로 표시해 두 정책의 시각적 강도를 맞춥니다. */
export function incentiveText(lot: Pick<Lot, 'discountRate' | 'pointRate'>) {
  if (lot.discountRate > 0) return `임박 할인 ${rateText(lot.discountRate)}`;
  if (lot.pointRate > 0) return `임박 적립 ${rateText(lot.pointRate)}`;
  return '';
}

export function IncentiveChip({ lot }: { lot: Pick<Lot, 'discountRate' | 'pointRate'> }) {
  const text = incentiveText(lot);
  return text ? <span className="chip chip--primary chip--small">{text}</span> : null;
}

export function expiryText(lot: Pick<Lot, 'remainingDays' | 'expiryDate'>, long: boolean) {
  if (long) return '기간 중 유통기한 여유';
  if (lot.remainingDays <= 1) return `${shortDate(lot.expiryDate)}까지 · 오늘이 판매 마지막 날`;
  return `${shortDate(lot.expiryDate)}까지 · 판매 ${lot.remainingDays}일 남음`;
}

function bestOffer(product: Product) {
  const lots = product.lots.filter(lot => lot.available > 0);
  const discount = Math.max(0, ...lots.map(lot => lot.discountRate));
  const points = Math.max(0, ...lots.map(lot => lot.pointRate));
  if (discount > 0) return `할인 최대 ${rateText(discount)}`;
  if (points > 0) return `적립 최대 ${rateText(points)}`;
  return '';
}

export function ShelfDialog({ department, catalog, onClose, onInspect }: {
  department: Department;
  catalog: Catalog;
  onClose: () => void;
  onInspect: (product: Product) => void;
}) {
  const zone = departments.find(item => item.id === department)!;
  const products = catalog.products.filter(product => product.department === department);
  return (
    <Dialog title={zone.name} detail="상품을 고르면 유통기한별 재고와 혜택을 볼 수 있어요" onClose={onClose}>
      {products.length === 0 ? <p className="muted">이 진열대에는 상품이 없어요.</p> : (
        <ul className="list shelf-list">
          {products.map(product => {
            const available = product.lots.reduce((sum, lot) => sum + lot.available, 0);
            const offer = bestOffer(product);
            return (
              <li key={product.id}>
                <button type="button" className="list-item" onClick={() => onInspect(product)}>
                  <Packaging product={product} />
                  <span>
                    <strong>{product.name}</strong>
                    <small>{won(product.price)} · 진열 {available}개 · 유통기한 {product.lots.length}종</small>
                  </span>
                  <span className="list-trail">{offer && <span className="chip chip--primary chip--small">{offer}</span>}<ChevronRight size={18} aria-hidden="true" /></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}

export function ItemDialog({ product, busy, onClose, onBack, onChange }: {
  product: Product;
  busy: boolean;
  onClose: () => void;
  onBack: () => void;
  onChange: (lot: Lot, delta: number) => void;
}) {
  return (
    <Dialog title={product.name} detail={`${product.size} · 정가 ${won(product.price)}`} onClose={onClose} back={onBack} wide>
      <div className="banner">
        <Info aria-hidden="true" />
        <p>같은 상품도 유통기한이 다른 묶음으로 진열돼요. 진열 재고는 같은 마트의 다른 참가자와 실시간으로 함께 쓰고, 담은 수량은 잠시 확보돼요.</p>
      </div>
      {product.lots.length === 0 ? <p className="muted">지금은 진열된 재고가 없어요.</p> : (
        <div className="table-wrap card">
          <table className="table lot-table">
            <thead><tr><th scope="col">유통기한</th><th scope="col" className="num">진열 재고</th><th scope="col" className="num">가격</th><th scope="col">혜택</th><th scope="col">담기</th></tr></thead>
            <tbody>
              {product.lots.map(lot => {
                const held = Math.max(0, lot.onHand - lot.available - lot.inMyCart);
                return (
                  <tr key={lot.id}>
                    <th scope="row">{expiryText(lot, !product.perishable)}</th>
                    <td className="num"><strong>{lot.available}개</strong>{held > 0 && <small>다른 참가자 장바구니 {held}개</small>}</td>
                    <td className="num">{lot.unitPrice < product.price ? <><s className="muted">{won(product.price)}</s> <strong>{won(lot.unitPrice)}</strong></> : won(lot.unitPrice)}</td>
                    <td>{incentiveText(lot) ? <><IncentiveChip lot={lot} />{lot.pointRate > 0 && <small>다음 날부터 사용</small>}</> : <span className="muted">없음</span>}</td>
                    <td>
                      <div className="qty" role="group" aria-label={`${shortDate(lot.expiryDate)}까지인 상품 담기`}>
                        <button type="button" className="icon-btn icon-btn--small" aria-label="1개 빼기" disabled={busy || lot.inMyCart === 0} onClick={() => onChange(lot, -1)}><Minus /></button>
                        <output aria-live="polite">{lot.inMyCart}</output>
                        <button type="button" className="icon-btn icon-btn--small qty-add" aria-label="1개 담기" disabled={busy || lot.available === 0} onClick={() => onChange(lot, 1)}><Plus /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}

export function CheckoutDialog({ state, catalog, busy, receipt, onClose, onPay }: {
  state: ParticipantState;
  catalog: Catalog;
  busy: boolean;
  receipt?: Receipt;
  onClose: () => void;
  onPay: (pointsToUse: number, key: string) => void;
}) {
  const [key] = useState(newKey);
  const products = useMemo(() => new Map(catalog.products.map(product => [product.id, product])), [catalog.products]);
  const lines = state.cart.map(line => ({ ...line, product: products.get(line.productId) }));
  const base = checkoutTotals(lines, 0);
  const limit = Math.min(state.points.usable, base.netTotal);
  const [points, setPoints] = useState(0);
  const used = Math.min(points, limit);
  const totals = checkoutTotals(lines, used);
  const overBudget = totals.cashPaid > state.budget.left;

  if (receipt) return <ReceiptDialog receipt={receipt} onClose={onClose} />;

  return (
    <Dialog title="결제" detail="가상 예산과 포인트로 결제해요. 실제 돈은 쓰이지 않아요." onClose={onClose} wide>
      {lines.length === 0 ? <p className="muted">장바구니가 비어 있어요. 진열대에서 상품을 담아 주세요.</p> : (
        <div className="checkout-grid">
          <section className="card" aria-label="결제할 상품">
            <ul className="list">
              {lines.map(line => (
                <li key={line.lotId} className="list-item">
                  {line.product ? <Packaging product={line.product} /> : <span />}
                  <span>
                    <strong>{line.product?.name}</strong>
                    <small>{line.discountRate > 0 ? `${won(line.listPrice)} → ${won(line.unitPrice)}` : won(line.unitPrice)} × {line.quantity}
                      {line.pointRate > 0 ? ` · 적립 ${rateText(line.pointRate)}` : ''}</small>
                  </span>
                  <strong className="tabular">{won(line.unitPrice * line.quantity)}</strong>
                </li>
              ))}
            </ul>
          </section>
          <section className="card checkout-summary" aria-label="결제 금액">
            <div className="card-body">
              <dl className="summary">
                <div><dt>정가 합계</dt><dd>{won(totals.listTotal)}</dd></div>
                {totals.discountTotal > 0 && <div><dt>임박 할인</dt><dd>−{won(totals.discountTotal)}</dd></div>}
                <div><dt>상품 금액</dt><dd>{won(totals.netTotal)}</dd></div>
                <div><dt>포인트 사용</dt><dd>−{pointsText(used)}</dd></div>
                <div className="summary-total"><dt>예산에서 결제</dt><dd>{won(totals.cashPaid)}</dd></div>
              </dl>
              <div className="field">
                <label htmlFor="points-to-use">사용할 포인트</label>
                <small>오늘 사용 가능 {pointsText(state.points.usable)}{state.points.pending > 0 ? ` · 내일부터 ${pointsText(state.points.pending)}` : ''}</small>
                <div className="point-row">
                  <input id="points-to-use" className="input" type="number" inputMode="numeric" min={0} max={limit} step={1} value={used}
                    disabled={limit === 0} onChange={event => setPoints(Math.max(0, Math.floor(Number(event.target.value) || 0)))} />
                  <button type="button" className="btn btn-outline" disabled={limit === 0} onClick={() => setPoints(limit)}>모두</button>
                  <button type="button" className="btn btn-outline" disabled={used === 0} onClick={() => setPoints(0)}>안 씀</button>
                </div>
                <input type="range" aria-label="사용할 포인트 조절" min={0} max={limit} step={10} value={used} disabled={limit === 0}
                  onChange={event => setPoints(Number(event.target.value))} />
              </div>
              <p className="summary-note">남은 예산 {won(state.budget.left)} → <strong>{won(state.budget.left - totals.cashPaid)}</strong></p>
              {totals.pointsEarnedRaw > 0 && <div className="banner banner--success"><Coins aria-hidden="true" /><p>적립 예정 <strong>{pointsText(totals.pointsEarnedRaw)}</strong> · 다음 날 방문부터 사용해요. 포인트로 낸 금액에는 적립되지 않아요.</p></div>}
              {overBudget && <div className="banner banner--error" role="alert"><TriangleAlert aria-hidden="true" /><p>남은 예산보다 {won(totals.cashPaid - state.budget.left)} 많아요. 상품을 빼거나 포인트를 더 써 주세요.</p></div>}
              <button type="button" className="btn btn-primary btn-block btn-large" disabled={busy || overBudget} onClick={() => onPay(used, key)}>
                {busy ? '결제 중…' : `${won(totals.cashPaid)} 가상 결제`}
              </button>
            </div>
          </section>
        </div>
      )}
    </Dialog>
  );
}

function ReceiptPaper({ receipt }: { receipt: Receipt }) {
  return (
    <section className="receipt" aria-label={`영수증 ${receipt.receiptNo}`}>
      <div className="receipt-head">
        <ReceiptText size={20} aria-hidden="true" />
        <strong>WASTEOFF MART</strong>
        <span>{receipt.period}기간 {receipt.day}일차 · {receipt.receiptNo}</span>
      </div>
      <div className="receipt-lines">
        {receipt.lines.map((line, index) => <div key={index}>
          <span>{line.name} × {line.quantity}{line.discountRate > 0 ? ` (할인 ${rateText(line.discountRate)})` : ''}{line.pointRate > 0 ? ` (적립 ${rateText(line.pointRate)})` : ''}</span>
          <strong>{won(line.unitPrice * line.quantity)}</strong>
        </div>)}
      </div>
      <dl className="receipt-total">
        {receipt.discountTotal > 0 && <div><dt>임박 할인</dt><dd>−{won(receipt.discountTotal)}</dd></div>}
        {receipt.pointsUsed > 0 && <div><dt>포인트 사용</dt><dd>−{pointsText(receipt.pointsUsed)}</dd></div>}
        <div className="receipt-charged"><dt>예산 결제</dt><dd>{won(receipt.cashPaid)}</dd></div>
        {receipt.pointsEarned > 0 && <div><dt>적립(다음 날부터)</dt><dd>+{pointsText(receipt.pointsEarned)}</dd></div>}
        {receipt.pointsCapped > 0 && <div><dt>적립 예산 소진으로 미적립</dt><dd>{pointsText(receipt.pointsCapped)}</dd></div>}
      </dl>
    </section>
  );
}

function ReceiptDialog({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  return (
    <Dialog title="결제를 마쳤어요" detail="영수증은 구매 내역에서 다시 볼 수 있어요" onClose={onClose} wide>
      <div className="receipt-layout">
        <ReceiptPaper receipt={receipt} />
        <div className="receipt-actions">
          <div className="banner banner--success"><CheckCircle2 aria-hidden="true" /><p>결제한 상품은 미션 진행 상황에 바로 반영돼요.</p></div>
          {receipt.pointsEarned > 0 && <div className="banner"><Coins aria-hidden="true" /><p><strong>+{pointsText(receipt.pointsEarned)}</strong> 적립 · {receipt.usableFromDay}일차부터 사용</p></div>}
          <button type="button" className="btn btn-primary btn-block" onClick={onClose}><ShoppingBasket /> 장보기 계속</button>
        </div>
      </div>
    </Dialog>
  );
}

export function HistoryDialog({ receipts, onClose }: { receipts: Receipt[] | undefined; onClose: () => void }) {
  return (
    <Dialog title="구매 내역" detail="기간이 바뀌면 예산과 포인트는 처음 상태로 돌아가요" onClose={onClose} wide>
      {!receipts ? <p className="loading" role="status">불러오는 중…</p> : receipts.length === 0 ? <p className="muted">아직 구매 내역이 없어요.</p> : (
        <div className="history-list">{receipts.map(receipt => <ReceiptPaper key={receipt.id} receipt={receipt} />)}</div>
      )}
    </Dialog>
  );
}
