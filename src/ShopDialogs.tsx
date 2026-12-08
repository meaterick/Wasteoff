import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, ReceiptText, X } from 'lucide-react';
import { checkoutTotals, pointsText, rateText, won } from '../shared/pricing.ts';
import labels from './assets/package-labels.webp';
import { shortDate, type Lot, type Product, type Receipt } from './api';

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

type IncentiveLot = Pick<Lot, 'discountRate' | 'pointRate' | 'unitPrice'>;

export function incentiveText(lot: IncentiveLot) {
  if (lot.discountRate > 0) return `할인 ${rateText(lot.discountRate)}`;
  if (lot.pointRate <= 0) return '';
  // 상품 1개를 포인트 사용 없이 결제할 때의 예상 적립입니다.
  const { pointsEarnedRaw } = checkoutTotals([{ ...lot, listPrice: lot.unitPrice, quantity: 1 }], 0);
  return `적립 ${rateText(lot.pointRate)} · 예상 +${pointsText(pointsEarnedRaw)}`;
}

/** 할인과 적립은 같은 모양의 칩으로 표시합니다. */
export function IncentiveChip({ lot }: { lot: IncentiveLot }) {
  const text = incentiveText(lot);
  return text ? <span className="chip chip--primary chip--small">임박 {text}</span> : null;
}

export function expiryText(lot: Pick<Lot, 'remainingDays' | 'expiryDate'>, long: boolean) {
  if (long) return '기간 중 유통기한 여유';
  if (lot.remainingDays <= 1) return `${shortDate(lot.expiryDate)}까지 · 오늘이 판매 마지막 날`;
  return `${shortDate(lot.expiryDate)}까지 · 판매 ${lot.remainingDays}일 남음`;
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
        {receipt.pointsEarned > 0 && <div><dt>{receipt.usableFromDay <= receipt.day ? '적립(바로 사용)' : '적립(다음 날부터)'}</dt><dd>+{pointsText(receipt.pointsEarned)}</dd></div>}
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
