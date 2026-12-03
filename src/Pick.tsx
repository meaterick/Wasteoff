// 상품 집기: 진열대 앞에서 유통기한별로 놓인 상품(앞줄이 먼저 들어온 것)을 보고, 하나를 집어 날짜 도장·가격표·혜택 스티커를
// 확인한 뒤 바구니에 넣습니다. 담은 것은 다시 꺼내 진열대에 돌려놓을 수 있어요.
import { useEffect, useState } from 'react';
import { Hand, Minus, ShoppingBasket, Undo2 } from 'lucide-react';
import { rateText, won } from '../shared/pricing.ts';
import type { Lot, Product } from './api';
import { Dialog, Packaging, expiryText } from './ShopDialogs';

const rowName = (index: number, count: number) => count === 1 ? '진열' : index === 0 ? '앞줄' : index === count - 1 ? '뒷줄' : '가운데 줄';
const stamp = (date: string) => date.replace(/-/g, '.');

export function PickDialog({ product, busy, onClose, onBack, onChange }: {
  product: Product;
  busy: boolean;
  onClose: () => void;
  onBack: () => void;
  onChange: (lot: Lot, delta: number) => void;
}) {
  // 실제 진열처럼 유통기한이 가까운 것이 앞줄에 있습니다.
  const lots = [...product.lots].sort((a, b) => a.expiryDay - b.expiryDay);
  // 처음 열면 남아 있는 줄 중 앞줄 상품을 이미 집어 든 상태로 시작합니다(바로 '담기' 한 번이면 됨).
  const [heldId, setHeldId] = useState<number | undefined>(() => lots.find(lot => lot.available > 0)?.id);
  const [flying, setFlying] = useState(0);
  const held = lots.find(lot => lot.id === heldId);
  const inBasket = lots.reduce((sum, lot) => sum + lot.inMyCart, 0);
  // Enter·E로도 담을 수 있어요.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.key === 'Enter' || event.code === 'KeyE') && !(event.target instanceof HTMLButtonElement) && !(event.target instanceof HTMLInputElement)) { event.preventDefault(); put(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  useEffect(() => { if (!flying) return; const timer = setTimeout(() => setFlying(0), 650); return () => clearTimeout(timer); }, [flying]);

  function put() {
    if (!held || busy || held.available === 0) return;
    onChange(held, 1);
    setFlying(Date.now());
  }

  return (
    <Dialog title={product.name} detail={`${product.size} · 정가 ${won(product.price)}`} onClose={onClose} back={onBack} wide>
      <div className="pick">
        <section className="pick-shelf" aria-label="진열대">
          {lots.length === 0 && <p className="muted pick-empty">지금은 진열된 상품이 없어요.</p>}
          {lots.map((lot, index) => {
            const others = Math.max(0, lot.onHand - lot.available - lot.inMyCart);
            const shown = Math.min(lot.available, 6);
            return (
              <button key={lot.id} type="button" className={'pick-row' + (lot.id === heldId ? ' pick-row--held' : '')} disabled={lot.available === 0 && lot.inMyCart === 0}
                aria-pressed={lot.id === heldId} onClick={() => setHeldId(lot.id)}
                aria-label={`${rowName(index, lots.length)} ${expiryText(lot, !product.perishable)}, ${won(lot.unitPrice)}, ${lot.available}개 남음`}>
                <span className="pick-row-label">{rowName(index, lots.length)}</span>
                <span className="pick-row-goods" aria-hidden="true">
                  {Array.from({ length: shown }, (_, i) => <Packaging key={i} product={product} className="pick-unit" />)}
                  {lot.available > shown && <span className="pick-more">+{lot.available - shown}</span>}
                  {lot.available === 0 && <span className="pick-gone">비어 있음</span>}
                </span>
                <span className="pick-tag">
                  <b className="tabular">{won(lot.unitPrice)}</b>
                  {lot.unitPrice < product.price && <s>{won(product.price)}</s>}
                  {lot.discountRate > 0 && <i className="pick-sticker pick-sticker--discount">{rateText(lot.discountRate)} 할인</i>}
                  {lot.pointRate > 0 && <i className="pick-sticker pick-sticker--points">{rateText(lot.pointRate)} 적립</i>}
                  <small>{product.perishable ? `~${stamp(lot.expiryDate).slice(5)}` : ''}{lot.inMyCart > 0 ? ` · 바구니 ${lot.inMyCart}` : ''}{others > 0 ? ` · 다른 손님 ${others}` : ''}</small>
                </span>
              </button>
            );
          })}
        </section>

        <section className="pick-hand" aria-live="polite">
          {!held ? (
            <div className="pick-hint"><Hand aria-hidden="true" /><p>{lots.some(lot => lot.available > 0) ? '진열대에서 집어 볼 줄을 고르세요.' : '지금은 모두 팔렸어요.'}<br /><small>같은 상품도 유통기한이 달라요. 앞줄일수록 먼저 들어온 상품이에요.</small></p></div>
          ) : (
            <>
              <div className="pick-held" key={held.id}>
                <Packaging product={product} className="pick-big" />
                {product.perishable && <span className="pick-date">유통기한 {stamp(held.expiryDate)}</span>}
                <span className="pick-price">{won(held.unitPrice)}</span>
                {held.discountRate > 0 && <span className="pick-badge pick-badge--discount">임박<br />{rateText(held.discountRate)}</span>}
                {held.pointRate > 0 && <span className="pick-badge pick-badge--points">적립<br />{rateText(held.pointRate)}</span>}
                {flying > 0 && <Packaging key={flying} product={product} className="pick-big pick-fly" />}
              </div>
              <p className="pick-info"><b>{expiryText(held, !product.perishable)}</b>
                <small>{held.discountRate > 0 ? `정가 ${won(product.price)}에서 할인` : held.pointRate > 0 ? '결제 금액의 일부를 포인트로 적립, 다음 날부터 사용' : '혜택 없음'} · 진열 {held.available}개</small></p>
              <div className="pick-actions">
                <button type="button" className="btn btn-primary btn-large" disabled={busy || held.available === 0} onClick={put}><ShoppingBasket size={18} /> 바구니에 담기 <kbd className="pick-kbd">Enter</kbd></button>
                <button type="button" className="btn btn-outline" onClick={() => setHeldId(undefined)}><Undo2 size={16} /> 내려놓기</button>
              </div>
              {held.inMyCart > 0 && <button type="button" className="btn btn-text pick-return" disabled={busy} onClick={() => onChange(held, -1)}>
                <Minus size={14} /> 바구니에서 하나 꺼내 돌려놓기 ({held.inMyCart}개 담음)</button>}
            </>
          )}
          <p className="pick-basket"><ShoppingBasket size={16} aria-hidden="true" /> 이 상품 바구니에 <b>{inBasket}개</b></p>
        </section>
      </div>
    </Dialog>
  );
}
