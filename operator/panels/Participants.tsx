import { useState, type FormEvent } from 'react';
import { Download, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from '../../src/api';
import type { Detail } from '../types';
import { Card, download } from '../ui';

export function ParticipantsPanel({ detail, onChanged, onError }: { detail: Detail; onChanged: (message: string) => void; onError: (message: string) => void }) {
  const base = `/api/operator/experiments/${detail.experiment.id}`;
  const [busy, setBusy] = useState(false);
  const marts = new Map(detail.marts.map(mart => [mart.id, mart]));
  const templates = new Map(detail.config.templates.map(template => [template.id, template.name]));

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await api<{ created: { code: string }[] }>('POST', `${base}/participants`, { count: Number(form.get('count')), prefix: String(form.get('prefix') ?? 'P') });
      onChanged(`참가자 ${result.created.length}명을 추가했어요.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : '추가하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number, code: string) {
    try {
      await api('DELETE', `${base}/participants/${id}`, {});
      onChanged(`${code}을(를) 삭제했어요.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : '삭제하지 못했어요.');
    }
  }

  function exportCards() {
    const rows = [['참가자 코드', 'PIN', '마트', '그룹', '순서', '미션 유형'], ...detail.participants.map(participant => {
      const mart = participant.mart_id ? marts.get(participant.mart_id) : undefined;
      return [participant.code, participant.pin, mart?.name ?? '', mart?.group_code ?? '', mart ? (mart.sequence === 'DP' ? '할인→포인트' : '포인트→할인') : '', templates.get(participant.template ?? '') ?? ''];
    })];
    download(`wasteoff-experiment${detail.experiment.id}-participants.csv`, '﻿' + rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
  }

  const counts = detail.marts.map(mart => ({ mart, n: detail.participants.filter(participant => participant.mart_id === mart.id).length }));

  return (
    <div className="op-stack">
      <Card title="참가자와 그룹" icon={<Users size={18} aria-hidden="true" />}
        actions={<button type="button" className="button button-secondary" onClick={exportCards}><Download size={15} /> 로그인 카드 CSV</button>}>
        <p className="op-hint">참가자는 개인정보 없이 코드와 PIN으로 접속해요. 그룹 A는 할인→포인트, 그룹 B는 포인트→할인 순서이며, 그룹마다 독립된 마트에서 재고를 공유해요.
          {detail.experiment.random_seed && <> 배정 시드 {detail.experiment.random_seed}.</>}</p>
        <p className="op-hint">{counts.map(({ mart, n }) => `${mart.name}(그룹 ${mart.group_code}) ${n}명`).join(' · ')} · 미배정 {detail.participants.filter(participant => !participant.mart_id).length}명</p>
        {!detail.locked && <form className="op-inline-form" onSubmit={add}>
          <label>추가 인원<input className="op-num" name="count" type="number" min={1} max={500} defaultValue={2} /></label>
          <label>코드 접두어<input className="op-num" name="prefix" defaultValue="P" maxLength={4} /></label>
          <button className="button button-secondary" disabled={busy}><UserPlus size={15} /> 추가</button>
        </form>}
        <div className="table-scroll">
          <table className="op-table">
            <thead><tr><th scope="col">코드</th><th scope="col">PIN</th><th scope="col">마트·그룹</th><th scope="col">순서</th><th scope="col">미션 유형</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
            <tbody>
              {detail.participants.map(participant => {
                const mart = participant.mart_id ? marts.get(participant.mart_id) : undefined;
                return (
                  <tr key={participant.id}>
                    <th scope="row">{participant.code}</th>
                    <td><code>{participant.pin}</code></td>
                    <td>{mart ? `${mart.name} · ${mart.group_code}` : <span className="op-muted">미배정</span>}</td>
                    <td>{mart ? (mart.sequence === 'DP' ? '할인 → 포인트' : '포인트 → 할인') : '—'}</td>
                    <td>{templates.get(participant.template ?? '') ?? '—'}</td>
                    <td>{!detail.locked && <button type="button" className="icon-button" aria-label={`${participant.code} 삭제`} onClick={() => void remove(participant.id, participant.code)}><Trash2 size={14} /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
