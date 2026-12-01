// Cloudflare 배포: 화면은 정적 자산(dist, /operator는 operator.html), /api/*는 실험 전체를 맡는 Durable Object 하나로 보냅니다.
// Durable Object는 요청을 한 번에 하나씩 처리하므로 Node 서버처럼 공유 재고·결제를 한 줄로 처리합니다.
import { DurableObject } from 'cloudflare:workers';
import { createCore } from '../server/core.ts';
import { DurableStore } from './durableStore.ts';

export interface Env {
  ASSETS: Fetcher;
  EXPERIMENT: DurableObjectNamespace<ExperimentHub>;
  OPERATOR_PASSWORD?: string;
  SEED_EXAMPLE?: string;
  GOOGLE_CLIENT_ID?: string;
}

export class ExperimentHub extends DurableObject<Env> {
  private core: ReturnType<typeof createCore>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.core = createCore({
      store: new DurableStore(ctx.storage),
      operatorPassword: env.OPERATOR_PASSWORD,
      seedExample: env.SEED_EXAMPLE !== '0',
      trustProxy: true,
      googleClientId: env.GOOGLE_CLIENT_ID,
      log: message => console.error(message),
    });
    if (this.core.generatedPassword) console.log(`운영자 비밀번호(처음 한 번만 표시): ${this.core.generatedPassword}`);
  }

  override fetch(request: Request) {
    return this.core.handle(request, request.headers.get('cf-connecting-ip') ?? 'unknown');
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return env.EXPERIMENT.get(env.EXPERIMENT.idFromName('main')).fetch(request);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
