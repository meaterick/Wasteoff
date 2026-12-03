import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, ChevronRight, ReceiptText, X } from 'lucide-react';
import { pointsText, rateText, won } from '../shared/pricing.ts';
import labels from './assets/package-labels.webp';
import { departments, type Department } from './catalog';
import { shortDate, type Catalog, type Lot, type Product, type Receipt } from './api';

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

export function ReceiptPaper({ receipt }: { receipt: Receipt }) {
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

export function HistoryDialog({ receipts, onClose }: { receipts: Receipt[] | undefined; onClose: () => void }) {
  return (
    <Dialog title="구매 내역" detail="기간이 바뀌면 예산과 포인트는 처음 상태로 돌아가요" onClose={onClose} wide>
      {!receipts ? <p className="loading" role="status">불러오는 중…</p> : receipts.length === 0 ? <p className="muted">아직 구매 내역이 없어요.</p> : (
        <div className="history-list">{receipts.map(receipt => <ReceiptPaper key={receipt.id} receipt={receipt} />)}</div>
      )}
    </Dialog>
  );
}
