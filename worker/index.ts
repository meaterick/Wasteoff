// Cloudflare 배포: 화면은 정적 자산(dist, /operator는 operator.html), /api/*는 실험 전체를 맡는 Durable Object 하나로 보냅니다.
// Durable Object는 요청을 한 번에 하나씩 처리하므로 Node 서버처럼 공유 재고·결제를 한 줄로 처리합니다.
import { DurableObject } from 'cloudflare:workers';
import { createCore } from '../server/core.ts';
import { DurableStore } from './durableStore.ts';

export interface Env {
  ASSETS: Fetcher;
  EXPERIMENT: DurableObjectNamespace<ExperimentHub>;
  OPERATOR_EMAILS?: string;
  SEED_EXAMPLE?: string;
  GOOGLE_CLIENT_ID?: string;
}

export class ExperimentHub extends DurableObject<Env> {
  private core: ReturnType<typeof createCore>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.core = createCore({
      store: new DurableStore(ctx.storage),
      operatorEmails: env.OPERATOR_EMAILS,
      seedExample: env.SEED_EXAMPLE !== '0',
      trustProxy: true,
      googleClientId: env.GOOGLE_CLIENT_ID,
      log: message => console.error(message),
    });
  }

  override async fetch(request: Request) {
    const response = await this.core.handle(request, request.headers.get('cf-connecting-ip') ?? 'unknown');
    await this.armAlarm();
    return response;
  }

  /** 아무도 접속하지 않아도 일정 시각에 깨어나 실험을 진행합니다. */
  override async alarm() {
    this.core.tick();
    await this.armAlarm();
  }

  private async armAlarm() {
    const next = this.core.nextWakeup();
    const current = await this.ctx.storage.getAlarm();
    if (next === undefined) { if (current !== null) await this.ctx.storage.deleteAlarm(); return; }
    if (current !== next + 500) await this.ctx.storage.setAlarm(next + 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return env.EXPERIMENT.get(env.EXPERIMENT.idFromName('main')).fetch(request);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
