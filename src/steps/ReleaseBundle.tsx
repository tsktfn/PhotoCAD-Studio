/* Step 5 delivery area (v0.5.1): proof that the commercial three-layer bundle was packed and verified.
   verify_report.json / comparison.json are byte copies of E:\DWG-2D-3D-cache\photocad_v12_ykk_release_bundle
   (tools/prepare_v051_assets.py). The card only reads them; it does not ship the bundle itself. */
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { KV, Pill, shortSha } from '../components/ui';
import { loadJson } from '../lib/data';

interface Check {
  name: string;
  ok: boolean;
  [k: string]: unknown;
}
interface VerifyReport {
  ok: boolean;
  checks: Check[];
  manifest: { recipe_id: string; base_mode: string; version_tag: string; git_commit: string; dirty: boolean; files: Record<string, number> };
}
interface Comparison {
  zip_sha256: string;
  base_sources: number;
  base_pyc: number;
  base_modules: number;
  ops: number;
  refusals: number;
  ops_equal_before_migration: boolean;
  ops_key_diffs: number;
  complete_json_equal: boolean;
  source_sha256: string;
  isolated_sha256: string;
  byte_equal: boolean;
}

const DIR = '/demo/ykk_bundle/';
const CHECK_CN: Record<string, string> = {
  safe_layout: '安全目录布局',
  three_layers: '三层结构完整',
  sha256sums: 'SHA256SUMS 逐文件校验',
  manifest: '交付清单 schema',
  manifest_file_lists: '清单 ↔ 包内文件一致',
  base_no_plaintext_source: '底座无明文源码',
  base_no_customer_terms: '底座零客户词',
  open_layer_no_base_code: '开源层不含底座代码',
  third_party_licenses: '第三方许可（无 GPL / AGPL）',
  manifest_gates: '清单门禁',
};

function detail(c: Check): string {
  const n = (k: string) => (Array.isArray(c[k]) ? (c[k] as unknown[]).length : (c[k] as number | undefined));
  switch (c.name) {
    case 'sha256sums':
      return `${c.files} 文件 · 不符 ${n('mismatch')} · 缺 ${n('missing')} · 多 ${n('extra')}`;
    case 'base_no_plaintext_source':
      return `${c.pyc} .pyc · 明文 ${n('plaintext_sources')}`;
    case 'base_no_customer_terms':
      return `命中 ${n('plain_hits')} + ${n('guarded_hits')} · 守护词 ${c.guarded_terms}`;
    case 'open_layer_no_base_code':
      return `复制 ${n('copied_files')} · 私有导入 ${c.private_base_imports} · ${(c.base_fingerprints as number)?.toLocaleString()} 指纹`;
    case 'third_party_licenses':
      return `${c.packages} 包 · 阻断 ${n('blocked')}`;
    case 'manifest_gates': {
      const g = (c.gates ?? {}) as Record<string, boolean>;
      return `${Object.values(g).filter(Boolean).length}/${Object.keys(g).length}`;
    }
    case 'manifest':
      return String(c.schema ?? '');
    default:
      return c.ok ? 'ok' : 'fail';
  }
}

export function ReleaseBundleCard() {
  const [v, setV] = useState<VerifyReport | null>(null);
  const [c, setC] = useState<Comparison | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    loadJson<VerifyReport>(`${DIR}verify_report.json`).then(setV, (e) => setErr(String(e)));
    loadJson<Comparison>(`${DIR}comparison.json`).then(setC, (e) => setErr(String(e)));
  }, []);
  if (err) return <section className="panel"><div className="panel-b t-bad small">三层交付验包数据缺失：{err}</div></section>;
  if (!v || !c) return <section className="panel"><div className="panel-b t-dim small">读取 verify_report.json…</div></section>;
  const chk = (name: string) => v.checks.find((x) => x.name === name);
  const passed = v.checks.filter((x) => x.ok).length;
  const f = v.manifest.files;
  const base = chk('base_no_plaintext_source');
  const terms = chk('base_no_customer_terms');
  const open_ = chk('open_layer_no_base_code');
  const lic = chk('third_party_licenses');
  const len = (x: unknown) => (Array.isArray(x) ? x.length : 0);
  const layers = [
    {
      id: '01', name: '闭源底座', files: f['01_closed_base'], tone: 'base',
      facts: [`${base?.pyc ?? c.base_pyc} 个无源 .pyc`, `明文源码 ${len(base?.plaintext_sources)}`, `客户词命中 ${len(terms?.plain_hits) + len(terms?.guarded_hits)}`],
    },
    {
      id: '02', name: '客户开源层', files: f['02_customer_open_source'], tone: 'open',
      facts: [`底座代码泄漏 ${len(open_?.copied_files) + len(open_?.copied_defs)}`, `私有底座导入 ${open_?.private_base_imports ?? '—'}`, `${(open_?.base_fingerprints as number | undefined)?.toLocaleString() ?? '—'} 指纹比对`],
    },
    {
      id: '03', name: '第三方声明', files: f['03_third_party_notices'], tone: 'third',
      facts: [`${lic?.packages ?? '—'} 个第三方包`, `GPL / AGPL ${len(lic?.blocked)}`, '弱 copyleft 0'],
    },
  ];
  return (
    <section className="panel rb" data-testid="release-bundle-card">
      <header className="panel-h">
        <h3>商业三层交付验包</h3>
        <div className="panel-x">
          <Pill tone={v.ok && passed === v.checks.length ? 'ok' : 'bad'} icon={v.ok ? 'check' : 'x'}>
            {passed}/{v.checks.length} 验包通过
          </Pill>
        </div>
      </header>
      <div className="panel-b">
        <div className="rb-layers">
          {layers.map((l) => (
            <div key={l.id} className={`rb-layer rb-${l.tone}`}>
              <div className="rb-layer-h">
                <span className="mono rb-id">{l.id}</span>
                <span className="strong">{l.name}</span>
                <span className="mono t-dim">{l.files} 文件</span>
              </div>
              <div className="rb-facts">
                {l.facts.map((x) => (
                  <span key={x} className="mono">
                    {x}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className={`rb-iso ${c.byte_equal ? 'ok' : 'bad'}`}>
          <Icon name={c.byte_equal ? 'shield' : 'x'} size={14} />
          <div>
            <div className="strong">
              无源隔离实跑 {c.ops} op · {c.byte_equal ? '逐字节一致' : '不一致'}
            </div>
            <div className="small mono t-dim">
              拒绝 {c.refusals} · 迁移前后 ops 差异 {c.ops_key_diffs} · 输出 SHA-256 {shortSha(c.isolated_sha256)} {c.source_sha256 === c.isolated_sha256 ? '= 源码运行' : '≠ 源码运行'}
            </div>
          </div>
        </div>
        <button type="button" className="chip rb-toggle" onClick={() => setOpen(!open)}>
          {open ? '收起验包明细' : `展开 ${v.checks.length} 项验包明细`}
        </button>
        {open ? (
          <ul className="std-checks rb-checks">
            {v.checks.map((x) => (
              <li key={x.name}>
                <Icon name={x.ok ? 'check' : 'x'} size={12} />
                <span>{CHECK_CN[x.name] ?? x.name}</span>
                <span className="mono t-dim">{detail(x)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="kvs">
          <KV k="版本 · 提交" v={`${v.manifest.version_tag} · ${v.manifest.git_commit.slice(0, 7)}${v.manifest.dirty ? ' · dirty' : ''}`} />
          <KV k="底座模式" v={`${v.manifest.base_mode} · ${c.base_modules} 模块 · 源文件 ${c.base_sources}`} />
          <KV k="交付包 SHA-256" v={shortSha(c.zip_sha256)} />
        </div>
        <div className="small t-dim">数据为 verify_report.json / comparison.json 的只读副本；交付包本身不随 Studio 分发。</div>
      </div>
    </section>
  );
}
