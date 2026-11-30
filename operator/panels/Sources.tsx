import { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, FileQuestion } from 'lucide-react';
import { api } from '../../src/api';
import type { Sources } from '../types';
import { Banner, Card } from '../ui';

const statusText = { used: '설정에 사용', reference: '타당성 확인에 참고', 'not-used': '확인만 함(미사용)' } as const;

const statusChip = { used: 'chip--success', reference: 'chip--primary', 'not-used': '' } as const;

export function SourcesPanel() {
  const [data, setData] = useState<Sources>();
  useEffect(() => { void api<Sources>('GET', '/api/sources').then(setData); }, []);
  if (!data) return <p className="loading" role="status">불러오는 중…</p>;
  return (
    <div className="stack">
      <Banner><p>{data.checkedOn}에 원문·원자료를 직접 확인한 내용이에요. 확인하지 못한 값은 실제 데이터로 쓰지 않고 아래 '가정값'에 따로 적었어요.</p></Banner>
      <div className="source-grid">
        {data.sources.map(source => (
          <Card key={source.id} title={source.name} icon={BookOpen}
            sub={<>{source.publisher} · <a href={source.url} target="_blank" rel="noreferrer noopener">원문 열기 <ExternalLink size={13} aria-hidden="true" /></a></>}
            actions={<span className={'chip chip--small ' + statusChip[source.status]}>{statusText[source.status]}</span>}>
            <dl className="defs">
              <div><dt>접근</dt><dd>{source.access}</dd></div>
              <div><dt>라이선스</dt><dd>{source.license}</dd></div>
              <div><dt>확인한 사실</dt><dd><ul className="bullet-list">{source.verified.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></div>
              <div><dt>이 실험에서의 사용</dt><dd><ul className="bullet-list">{source.usage.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></div>
              <div><dt>한계</dt><dd><ul className="bullet-list">{source.limits.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></div>
            </dl>
          </Card>
        ))}
      </div>
      <Card title="가정값(수정 가능)" icon={FileQuestion} flush sub="실제 데이터가 아닌 값이에요. '실험 설정'에서 바꿀 수 있어요.">
        <div className="table-wrap">
          <table className="table table--dense">
            <thead><tr><th scope="col">항목</th><th scope="col">값</th><th scope="col">근거·이유</th></tr></thead>
            <tbody>{data.assumptions.map(item => <tr key={item.key}><th scope="row">{item.key}</th><td>{item.value}</td><td className="muted">{item.reason}</td></tr>)}</tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
