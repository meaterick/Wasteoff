import { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, FileQuestion } from 'lucide-react';
import { api } from '../../src/api';
import type { Sources } from '../types';
import { Card } from '../ui';

const statusText = { used: '설정에 사용', reference: '타당성 확인에 참고', 'not-used': '확인만 함(미사용)' } as const;

export function SourcesPanel() {
  const [data, setData] = useState<Sources>();
  useEffect(() => { void api<Sources>('GET', '/api/sources').then(setData); }, []);
  if (!data) return <p className="loading-copy" role="status">불러오는 중…</p>;
  return (
    <div className="op-stack">
      <p className="op-hint">{data.checkedOn}에 원문·원자료를 직접 확인한 내용이에요. 확인하지 못한 값은 실제 데이터로 쓰지 않고 아래 '가정값'에 따로 적었어요.</p>
      <div className="op-source-grid">
        {data.sources.map(source => (
          <Card key={source.id} title={source.name} icon={<BookOpen size={18} aria-hidden="true" />}
            actions={<span className={'op-badge op-badge--' + source.status}>{statusText[source.status]}</span>}>
            <p className="op-hint">{source.publisher} · <a href={source.url} target="_blank" rel="noreferrer noopener">원문 <ExternalLink size={13} aria-hidden="true" /></a></p>
            <dl className="op-defs">
              <div><dt>접근</dt><dd>{source.access}</dd></div>
              <div><dt>라이선스</dt><dd>{source.license}</dd></div>
              <div><dt>확인한 사실</dt><dd><ul className="op-list">{source.verified.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></div>
              <div><dt>이 실험에서의 사용</dt><dd><ul className="op-list">{source.usage.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></div>
              <div><dt>한계</dt><dd><ul className="op-list">{source.limits.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></div>
            </dl>
          </Card>
        ))}
      </div>
      <Card title="가정값(수정 가능)" icon={<FileQuestion size={18} aria-hidden="true" />}>
        <div className="table-scroll">
          <table className="op-table">
            <thead><tr><th scope="col">항목</th><th scope="col">값</th><th scope="col">근거·이유</th></tr></thead>
            <tbody>{data.assumptions.map(item => <tr key={item.key}><th scope="row">{item.key}</th><td>{item.value}</td><td>{item.reason}</td></tr>)}</tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
