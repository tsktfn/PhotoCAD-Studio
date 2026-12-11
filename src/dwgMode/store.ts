/* One small store shared by the DWG rail (left column, rendered by App) and the DWG page (main column). */
import { useSyncExternalStore } from 'react';
import { buildItem, cidOf, countsOf, decideLocal, TransitionError, type LocalDecision } from './confirm';
import { dwgApi, loadDwgData } from './data';
import type { AuditEntry, ConfirmItem, DecisionInput, DwgData, StatusCounts } from './types';

export type DwgStep = 1 | 2 | 3 | 4;
export type SyncMode = 'api' | 'local';

export interface DwgState {
  step: DwgStep;
  visited: DwgStep[];
  data: DwgData | null;
  loadError: string | null;
  items: Record<string, ConfirmItem>;
  order: string[];
  mode: SyncMode | null;
  busy: Record<string, boolean>;
  errors: Record<string, string>;
  auditLocal: AuditEntry[];
  /** card to bring into view on Step 2 */
  focus: { cid: string; nonce: number } | null;
  selectedCid: string | null;
  part: string;
  lastSync: number | null;
}

const LS_KEY = 'pcs.dwg.confirmations.v1';
const LS_STEP = 'pcs.dwg.step';

let state: DwgState = {
  step: (Number(localStorage.getItem(LS_STEP)) as DwgStep) || 1,
  visited: [1],
  data: null,
  loadError: null,
  items: {},
  order: [],
  mode: null,
  busy: {},
  errors: {},
  auditLocal: [],
  focus: null,
  selectedCid: 'hc.tlj300-01-01.ASM-0005',
  part: 'TLJ300-01-01-04',
  lastSync: null,
};
if (![1, 2, 3, 4].includes(state.step)) state.step = 1;
if (!state.visited.includes(state.step)) state.visited = [1, state.step];

const listeners = new Set<() => void>();
function set(patch: Partial<DwgState> | ((s: DwgState) => Partial<DwgState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function useDwg(): DwgState {
  return useSyncExternalStore(subscribe, () => state);
}
export const getDwg = () => state;

export function gotoStep(step: DwgStep) {
  localStorage.setItem(LS_STEP, String(step));
  set((s) => ({ step, visited: s.visited.includes(step) ? s.visited : [...s.visited, step] }));
}
export const selectPart = (part: string) => set({ part });
export const selectCard = (cid: string | null) => set({ selectedCid: cid });

/** Jump to a confirmation card on Step 2 (from Step 1 findings or Step 4 cited ASM ids). */
export function focusCard(cid: string) {
  set({ focus: { cid, nonce: Date.now() }, selectedCid: cid });
  gotoStep(2);
}
export function findCid(packId: string, assumptionId: string): string | null {
  const cid = cidOf(packId, assumptionId);
  return state.items[cid] ? cid : null;
}

/* ---- local (offline) persistence ---- */
function readLocal(): { decisions: Record<string, LocalDecision>; audit: AuditEntry[] } {
  try {
    const j = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}');
    return { decisions: j.decisions ?? {}, audit: Array.isArray(j.audit) ? j.audit : [] };
  } catch {
    return { decisions: {}, audit: [] };
  }
}
function writeLocal(decisions: Record<string, LocalDecision>, audit: AuditEntry[]) {
  localStorage.setItem(LS_KEY, JSON.stringify({ decisions, audit }));
}
function localItems(data: DwgData): { items: Record<string, ConfirmItem>; order: string[]; audit: AuditEntry[] } {
  const { decisions, audit } = readLocal();
  const items: Record<string, ConfirmItem> = {};
  const order: string[] = [];
  for (const p of data.packs) {
    for (const e of p.assumptions) {
      const it = buildItem(p, e, decisions[cidOf(p.pack_id, e.assumption_id)]);
      items[it.confirmation_id] = it;
      order.push(it.confirmation_id);
    }
  }
  return { items, order, audit };
}

let loading: Promise<void> | null = null;
export function ensureLoaded(): Promise<void> {
  if (state.data || loading) return loading ?? Promise.resolve();
  loading = (async () => {
    try {
      const data = await loadDwgData();
      set({ data, loadError: null });
      await syncConfirmations();
    } catch (e) {
      set({ loadError: e instanceof Error ? e.message : String(e) });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** Pull every confirmation from the API; if it is not reachable, use the browser copy (same rules). */
export async function syncConfirmations(): Promise<void> {
  const data = state.data;
  if (!data) return;
  const r = await dwgApi.list();
  if (r.ok && r.json) {
    const items: Record<string, ConfirmItem> = {};
    const order = r.json.items.map((it) => {
      items[it.confirmation_id] = it;
      return it.confirmation_id;
    });
    set({ items, order, mode: 'api', lastSync: Date.now() });
    return;
  }
  const l = localItems(data);
  set({ items: l.items, order: l.order, auditLocal: l.audit, mode: 'local', lastSync: Date.now() });
}

export async function decide(cid: string, input: DecisionInput): Promise<void> {
  const item = state.items[cid];
  if (!item || state.busy[cid]) return;
  set((s) => ({ busy: { ...s.busy, [cid]: true }, errors: { ...s.errors, [cid]: '' } }));
  try {
    if (state.mode === 'api') {
      const body = {
        confirmation_id: cid,
        decision: input.decision,
        decided_by: 'operator',
        binding: item.expected_binding,
        resolution:
          input.decision === 'override' ? ('custom' in input ? { kind: 'custom', value: input.custom } : { option_id: input.option_id }) : undefined,
      };
      const r = await dwgApi.decide(body);
      if (r.ok && r.json) {
        const next = r.json.item;
        set((s) => ({ items: { ...s.items, [cid]: next }, lastSync: Date.now() }));
        return;
      }
      if (r.status !== 0 && r.status !== 503) {
        const msg = (r.json as unknown as { message?: string; error?: string } | null)?.message ?? `HTTP ${r.status}`;
        set((s) => ({ errors: { ...s.errors, [cid]: msg } }));
        if (r.status === 409) {
          const g = await dwgApi.get(cid);
          if (g.ok && g.json) set((s) => ({ items: { ...s.items, [cid]: g.json! } }));
        }
        return;
      }
      // API went away: continue in the browser, said so on the page
      const data = state.data!;
      const l = localItems(data);
      set({ items: l.items, order: l.order, auditLocal: l.audit, mode: 'local' });
    }
    const cur = state.items[cid];
    const { decision, audit, idempotent } = decideLocal(cur, input);
    if (idempotent) return;
    const { decisions, audit: led } = readLocal();
    decisions[cid] = decision;
    const nextAudit = audit ? [...led, audit] : led;
    writeLocal(decisions, nextAudit);
    const pack = state.data!.packs.find((p) => p.pack_id === cur.pack_id)!;
    const e = pack.assumptions.find((a) => a.assumption_id === cur.assumption.assumption_id)!;
    set((s) => ({ items: { ...s.items, [cid]: buildItem(pack, e, decision) }, auditLocal: nextAudit, lastSync: Date.now() }));
  } catch (err) {
    const msg = err instanceof TransitionError ? `已决定的确认不会被重新打开：${err.message}` : err instanceof Error ? err.message : String(err);
    set((s) => ({ errors: { ...s.errors, [cid]: msg } }));
  } finally {
    set((s) => ({ busy: { ...s.busy, [cid]: false } }));
  }
}

export async function resetConfirmations(): Promise<void> {
  if (state.mode === 'api') {
    const r = await dwgApi.reset();
    if (r.ok) {
      await syncConfirmations();
      return;
    }
  }
  writeLocal({}, []);
  if (state.data) {
    const l = localItems(state.data);
    set({ items: l.items, order: l.order, auditLocal: [], errors: {} });
  }
}

export function countsFor(cids: string[]): StatusCounts {
  return countsOf(cids.map((c) => state.items[c]).filter(Boolean));
}
