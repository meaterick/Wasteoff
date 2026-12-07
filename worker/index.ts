// Cloudflare 배포: 화면은 정적 자산(dist, /operator는 operator.html), /api/*는 실험 전체를 맡는 Durable Object 하나로 보냅니다.
// Durable Object는 요청을 한 번에 하나씩 처리하므로 Node 서버처럼 공유 재고·결제를 한 줄로 처리합니다.
import { DurableObject } from 'cloudflare:workers';
import { createCore } from '../server/core.ts';
import { DurableStore } from './durableStore.ts';

/** 배포 확인용 표시. 응답 헤더 x-worker-build(Worker)·x-hub-build(Durable Object)로 어느 코드가 도는지 봅니다. */
const BUILD = '2026-12-07-diag';

export interface Env {
  ASSETS: Fetcher;
  EXPERIMENT: DurableObjectNamespace<ExperimentHub>;
  OPERATOR_EMAILS?: string;
  SEED_EXAMPLE?: string;
  GOOGLE_CLIENT_ID?: string;
  CF_VERSION_METADATA?: WorkerVersionMetadata;
}

export class ExperimentHub extends DurableObject<Env> {
  private core?: ReturnType<typeof createCore>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  /** 실험 서버는 첫 요청 때 만듭니다(만들다 실패해도 오류 내용을 응답으로 돌려주기 위해). */
  private getCore() {
    this.core ??= createCore({
      store: new DurableStore(this.ctx.storage),
      operatorEmails: this.env.OPERATOR_EMAILS,
      seedExample: this.env.SEED_EXAMPLE !== '0',
      trustProxy: true,
      googleClientId: this.env.GOOGLE_CLIENT_ID,
      log: message => console.error(message),
    });
    return this.core;
  }

  override async fetch(request: Request) {
    try {
      const response = await this.getCore().handle(request, request.headers.get('cf-connecting-ip') ?? 'unknown');
      try { await this.armAlarm(); } catch (error) { console.error('알람 예약 실패', error); }
      const tagged = new Response(response.body, response);
      tagged.headers.set('x-hub-build', BUILD);
      await this.restartIfStale(request.headers.get('x-worker-version'));
      return tagged;
    } catch (error) {
      console.error('실험 서버 오류', error);
      return Response.json({ error: '서버에서 요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error) },
        { status: 500, headers: { 'x-hub-build': BUILD } });
    }
  }

  /**
   * 배포 뒤에도 이 객체가 예전 코드로 계속 살아 있는 경우가 있어서, Worker가 알려 준 버전과 다르면
   * 응답 직후 스스로 재시작합니다. 재시작이 되풀이되지 않게 마지막 재시작 시각을 저장소에 적어 10분에 한 번만 합니다.
   */
  private async restartIfStale(workerVersion: string | null) {
    const mine = this.env.CF_VERSION_METADATA?.id;
    if (!workerVersion || !mine || workerVersion === mine) return;
    const last = Number(await this.ctx.storage.get('restart_at') ?? 0);
    if (Date.now() - last < 10 * 60_000) return;
    await this.ctx.storage.put('restart_at', Date.now());
    console.error(`예전 코드(${mine})로 실행 중이라 새 버전(${workerVersion})으로 재시작합니다.`);
    setTimeout(() => { try { this.ctx.abort('새 버전으로 재시작'); } catch { /* 재시작 중 */ } }, 500);
  }

  /** 아무도 접속하지 않아도 일정 시각에 깨어나 실험을 진행합니다. */
  override async alarm() {
    try {
      this.getCore().tick();
      await this.armAlarm();
    } catch (error) {
      console.error('알람 처리 실패', error);
    }
  }

  private async armAlarm() {
    const next = this.getCore().nextWakeup();
    const current = await this.ctx.storage.getAlarm();
    if (next === undefined) { if (current !== null) await this.ctx.storage.deleteAlarm(); return; }
    if (current !== next + 500) await this.ctx.storage.setAlarm(next + 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      // 지금 Worker 버전을 Durable Object에 알려 줍니다(참가자가 보낸 같은 이름 헤더는 덮어씀).
      const forwarded = new Request(request);
      forwarded.headers.set('x-worker-version', env.CF_VERSION_METADATA?.id ?? '');
      try {
        const response = await env.EXPERIMENT.get(env.EXPERIMENT.idFromName('main')).fetch(forwarded);
        const tagged = new Response(response.body, response);
        tagged.headers.set('x-worker-build', BUILD);
        return tagged;
      } catch (error) {
        // Durable Object에 닿지 못함(사용량 한도 초과·재시작 중 등). 1101 대신 이유를 알려 줍니다.
        console.error('Durable Object 호출 실패', error);
        return Response.json({ error: '실험 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error) },
          { status: 503, headers: { 'x-worker-build': BUILD } });
      }
    }
    const response = await env.ASSETS.fetch(request);
    // 링크 미리보기(카카오톡·인스타·페이스북)는 절대 주소를 요구해서, 참가자 첫 화면의 og:image·og:url을 지금 도메인으로 채웁니다.
    if (!(response.headers.get('content-type') ?? '').includes('text/html') || url.pathname.startsWith('/operator')) return response;
    // 주소에서는 숫자 실험 번호(?e=)만 옮겨 적습니다(다른 값은 HTML에 넣지 않음).
    const experiment = /^\d{1,9}$/.test(url.searchParams.get('e') ?? '') ? `/?e=${url.searchParams.get('e')}` : '/';
    return new HTMLRewriter()
      .on('meta[property="og:image"]', { element: element => { element.setAttribute('content', `${url.origin}/og.jpg`); } })
      .on('meta[property="og:url"]', { element: element => { element.setAttribute('content', `${url.origin}${experiment}`); } })
      .transform(response);
  },
} satisfies ExportedHandler<Env>;
