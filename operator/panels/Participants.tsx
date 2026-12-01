import { useState, type FormEvent } from 'react';
import { Download, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from '../../src/api';
import type { Detail } from '../types';
import { Banner, Card, download, FilterField, Modal, StatTile } from '../ui';

export function ParticipantsPanel({ detail, onChanged, onError }: { detail: Detail; onChanged: (message: string) => void; onError: (message: string) => void }) {
  const base = `/api/operator/experiments/${detail.experiment.id}`;
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const marts = new Map(detail.marts.map(mart => [mart.id, mart]));
  const templates = new Map(detail.config.templates.map(template => [template.id, template.name]));
  const needle = query.trim().toLowerCase();
  const rows = detail.participants.filter(participant => participant.code.toLowerCase().includes(needle) || (participant.google_email ?? '').toLowerCase().includes(needle));
  const unassigned = detail.participants.filter(participant => !participant.mart_id).length;

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ created: { code: string }[] }>('POST', `${base}/participants`, { count: Number(form.get('count')), prefix: String(form.get('prefix') ?? 'P') });
      setAdding(false);
      onChanged(`참가자 ${result.created.length}명을 추가했어요.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : '추가하지 못했어요.');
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
    const header = ['참가자 코드', 'PIN', '구글 계정', '마트', '그룹', '순서', '미션 유형'];
    const body = detail.participants.map(participant => {
      const mart = participant.mart_id ? marts.get(participant.mart_id) : undefined;
      return [participant.code, participant.pin, participant.google_email ?? '', mart?.name ?? '', mart?.group_code ?? '', mart ? (mart.sequence === 'DP' ? '할인→포인트' : '포인트→할인') : '', templates.get(participant.template ?? '') ?? ''];
    });
    download(`wasteoff-experiment${detail.experiment.id}-participants.csv`, '﻿' + [header, ...body].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
  }

  return (
    <div className="stack">
      <div className="tile-grid">
        <StatTile label="전체 참가자" value={`${detail.participants.length}명`} />
        {detail.marts.map(mart => (
          <StatTile key={mart.id} label={`${mart.name} · 그룹 ${mart.group_code}`} value={`${detail.participants.filter(participant => participant.mart_id === mart.id).length}명`}
            sub={mart.sequence === 'DP' ? '할인 → 포인트' : '포인트 → 할인'} />
        ))}
        <StatTile label="미배정" value={`${unassigned}명`} sub={detail.experiment.random_seed ? `배정 시드 ${detail.experiment.random_seed}` : '진행 단계에서 무작위 배정'} />
      </div>
      <Card title="참가자 목록" icon={Users} flush sub="코드·PIN 또는 구글 계정으로 접속해요(구글 참가자는 G로 시작). 같은 마트 참가자는 재고를 공유해요."
        actions={<>
          <FilterField value={query} onChange={setQuery} placeholder="코드·이메일로 필터" />
          {!detail.locked && <button type="button" className="btn btn-outline" onClick={() => setAdding(true)}><UserPlus /> 참가자 추가</button>}
          <button type="button" className="btn btn-outline" onClick={exportCards}><Download /> 로그인 카드 CSV</button>
        </>}>
        <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">코드</th><th scope="col">PIN</th><th scope="col">구글 계정</th><th scope="col">마트·그룹</th><th scope="col">순서</th><th scope="col">미션 유형</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
            <tbody>
              {rows.map(participant => {
                const mart = participant.mart_id ? marts.get(participant.mart_id) : undefined;
                return (
                  <tr key={participant.id}>
                    <th scope="row" className="tabular">{participant.code}</th>
                    <td><code className="code">{participant.pin}</code></td>
                    <td className="muted">{participant.google_email ?? '—'}</td>
                    <td>{mart ? <span className="chip chip--outline chip--small">{mart.name} · {mart.group_code}</span> : <span className="chip chip--warning chip--small">미배정</span>}</td>
                    <td>{mart ? (mart.sequence === 'DP' ? '할인 → 포인트' : '포인트 → 할인') : '—'}</td>
                    <td>{templates.get(participant.template ?? '') ?? '—'}</td>
                    <td className="num">{!detail.locked && <button type="button" className="icon-btn icon-btn--small" aria-label={`${participant.code} 삭제`} onClick={() => void remove(participant.id, participant.code)}><Trash2 /></button>}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={7} className="muted">조건에 맞는 참가자가 없어요.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      {detail.locked && <Banner><p>실험이 시작되어 참가자 추가·삭제와 배정은 고정되었어요.</p></Banner>}
      {adding && <Modal title="참가자 추가" detail="코드는 접두어 + 두 자리 번호로 만들고, PIN은 4자리로 자동 생성해요." onClose={() => setAdding(false)}>
        <form className="form-grid" onSubmit={add}>
          <label className="field">추가 인원<input name="count" type="number" min={1} max={500} defaultValue={2} /></label>
          <label className="field">코드 접두어<input name="prefix" defaultValue="P" maxLength={4} /></label>
          <div className="dialog-actions"><button type="button" className="btn btn-text" onClick={() => setAdding(false)}>취소</button><button className="btn btn-primary">추가</button></div>
        </form>
      </Modal>}
    </div>
  );
}
