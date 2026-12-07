import { useState } from 'react';
import { Download, Trash2, Users } from 'lucide-react';
import { periodsOf } from '../../shared/exampleData.ts';
import { sequenceLabel } from '../../shared/pricing.ts';
import { api } from '../../src/api';
import type { Detail } from '../types';
import { Banner, Card, download, FilterField, StatTile } from '../ui';

export function ParticipantsPanel({ detail, onChanged, onError }: { detail: Detail; onChanged: (message: string) => void; onError: (message: string) => void }) {
  const base = `/api/operator/experiments/${detail.experiment.id}`;
  const [query, setQuery] = useState('');
  const marts = new Map(detail.marts.map(mart => [mart.id, mart]));
  const templates = new Map(detail.config.templates.map(template => [template.id, template.name]));
  const needle = query.trim().toLowerCase();
  const rows = detail.participants.filter(participant => participant.code.toLowerCase().includes(needle) || (participant.google_email ?? '').toLowerCase().includes(needle));
  const real = detail.participants.filter(participant => !participant.test);
  const unassigned = real.filter(participant => !participant.mart_id).length;

  async function remove(id: number, code: string) {
    try {
      await api('DELETE', `${base}/participants/${id}`, {});
      onChanged(`${code}을(를) 삭제했어요.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : '삭제하지 못했어요.');
    }
  }

  function exportCards() {
    const header = ['참가자 코드', '계정', '마트', '그룹', '순서', '미션 유형'];
    const body = real.map(participant => {
      const groupId = participant.group_mart_id ?? participant.mart_id;
      const mart = groupId ? marts.get(groupId) : undefined;
      return [participant.code, participant.google_email ?? '', mart?.name ?? '', mart?.group_code ?? '', mart ? sequenceLabel(mart.sequence, periodsOf(detail.config)) : '', templates.get(participant.template ?? '') ?? ''];
    });
    download(`wasteoff-experiment${detail.experiment.id}-participants.csv`, '﻿' + [header, ...body].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
  }

  return (
    <div className="stack">
      <div className="tile-grid">
        <StatTile label="전체 참가자" value={`${real.length}명`} />
        {detail.marts.map(mart => (
          <StatTile key={mart.id} label={`${mart.name} · 그룹 ${mart.group_code}`} value={`${real.filter(participant => (participant.group_mart_id ?? participant.mart_id) === mart.id).length}명`}
            sub={sequenceLabel(mart.sequence, periodsOf(detail.config))} />
        ))}
        <StatTile label="미배정" value={`${unassigned}명`} sub={detail.experiment.random_seed ? `배정 시드 ${detail.experiment.random_seed}` : '등록 순서대로 교대 배정'} />
      </div>
      <Card title="참가자 목록" icon={Users} flush sub="참가자는 공유 링크로 로그인 없이 참여하면 자동 등록돼요(같은 기기는 한 번만). 익명 참가자는 '익명 참가자'로 보여요."
        actions={<>
          <FilterField value={query} onChange={setQuery} placeholder="코드·이메일로 필터" />
          <button type="button" className="btn btn-outline" onClick={exportCards}><Download /> 참가자 명단 CSV</button>
        </>}>
        <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">코드</th><th scope="col">계정</th><th scope="col">마트·그룹</th><th scope="col">순서</th><th scope="col">미션 유형</th><th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
            <tbody>
              {rows.map(participant => {
                const groupId = participant.group_mart_id ?? participant.mart_id;
                const mart = groupId ? marts.get(groupId) : undefined;
                return (
                  <tr key={participant.id}>
                    <th scope="row" className="tabular">{participant.code}{participant.test ? <small> · 테스트</small> : null}</th>
                    <td className="muted">{participant.google_email ?? '—'}</td>
                    <td>{mart ? <span className="chip chip--outline chip--small">{mart.name} · {mart.group_code}</span> : <span className="chip chip--warning chip--small">미배정</span>}</td>
                    <td>{mart ? (sequenceLabel(mart.sequence, periodsOf(detail.config))) : '—'}</td>
                    <td>{templates.get(participant.template ?? '') ?? '—'}</td>
                    <td className="num">{!detail.locked && <button type="button" className="icon-btn icon-btn--small" aria-label={`${participant.code} 삭제`} onClick={() => void remove(participant.id, participant.code)}><Trash2 /></button>}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={6} className="muted">{detail.participants.length === 0 ? '아직 등록한 참가자가 없어요. 실험 진행 패널의 공유 링크를 올려 참여를 받으세요.' : '조건에 맞는 참가자가 없어요.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      {detail.locked && <Banner><p>실험이 시작되어 참가자 추가·삭제와 배정은 고정되었어요.</p></Banner>}
    </div>
  );
}
