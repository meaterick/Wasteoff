// 장보기 미션 달성 판정. 사용일까지 유통기한이 남은 상품을 사용일 이전에 산 경우만 인정합니다.

export type MissionTask = { id: number; productId: number; quantity: number; useDay: number };
export type PurchasedUnits = { productId: number; day: number; expiryDay: number; quantity: number };
export type TaskProgress = MissionTask & { fulfilled: number };

export function evaluateMissions(tasks: MissionTask[], purchases: PurchasedUnits[]) {
  const pool = purchases.map(purchase => ({ ...purchase, left: purchase.quantity }));
  const ordered = tasks.slice().sort((a, b) => a.useDay - b.useDay || a.id - b.id);
  const progress = new Map<number, number>();
  for (const task of ordered) {
    let needed = task.quantity;
    const candidates = pool
      .filter(unit => unit.productId === task.productId && unit.left > 0 && unit.day <= task.useDay && unit.expiryDay >= task.useDay)
      .sort((a, b) => a.expiryDay - b.expiryDay || a.day - b.day);
    for (const unit of candidates) {
      if (needed === 0) break;
      const take = Math.min(needed, unit.left);
      unit.left -= take;
      needed -= take;
    }
    progress.set(task.id, task.quantity - needed);
  }
  const results: TaskProgress[] = tasks.map(task => ({ ...task, fulfilled: progress.get(task.id) ?? 0 }));
  const required = tasks.reduce((sum, task) => sum + task.quantity, 0);
  const fulfilled = results.reduce((sum, task) => sum + task.fulfilled, 0);
  return { tasks: results, required, fulfilled, ratio: required ? fulfilled / required : 0 };
}
