import type { ReactNode } from 'react';
import { Icon } from './Icon';

export function Switch({ checked, onChange, label, desc, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string; id: string }) {
  return (
    <label className="sw-row" htmlFor={id}>
      <span className="sw-text">
        <span className="sw-label">{label}</span>
        {desc ? <span className="sw-desc">{desc}</span> : null}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        className={`sw ${checked ? 'on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="sw-knob" />
      </button>
    </label>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, ariaLabel, size = 'md',
}: { value: T; options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[]; onChange: (v: T) => void; ariaLabel: string; size?: 'sm' | 'md' }) {
  return (
    <div className={`seg seg-${size}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          className={value === o.value ? 'active' : ''}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'accent';

export function Pill({ tone = 'neutral', children, icon, title }: { tone?: Tone; children: ReactNode; icon?: string; title?: string }) {
  return (
    <span className={`pill pill-${tone}`} title={title}>
      {icon ? <Icon name={icon} size={12} /> : <span className="pill-dot" />}
      {children}
    </span>
  );
}

export function Panel({ title, extra, children, className = '', flush = false }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`panel ${className}`}>
      {title ? (
        <header className="panel-h">
          <h3>{title}</h3>
          {extra ? <div className="panel-x">{extra}</div> : null}
        </header>
      ) : null}
      <div className={flush ? 'panel-b flush' : 'panel-b'}>{children}</div>
    </section>
  );
}

export function KV({ k, v, mono = true, tone }: { k: ReactNode; v: ReactNode; mono?: boolean; tone?: Tone }) {
  return (
    <div className="kv">
      <span className="kv-k">{k}</span>
      <span className={`kv-v ${mono ? 'mono' : ''} ${tone ? `t-${tone}` : ''}`}>{v}</span>
    </div>
  );
}

export function Stat({ label, value, unit, sub, tone }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: Tone }) {
  return (
    <div className={`stat ${tone ? `t-${tone}` : ''}`}>
      <div className="stat-l">{label}</div>
      <div className="stat-v">
        <span className="mono">{value}</span>
        {unit ? <span className="stat-u">{unit}</span> : null}
      </div>
      {sub ? <div className="stat-s">{sub}</div> : null}
    </div>
  );
}

export function Btn({
  children, onClick, kind = 'default', icon, iconRight, disabled, title, size = 'md', type = 'button', href, download,
}: {
  children?: ReactNode; onClick?: () => void; kind?: 'default' | 'primary' | 'ghost' | 'danger'; icon?: string; iconRight?: string;
  disabled?: boolean; title?: string; size?: 'sm' | 'md' | 'lg'; type?: 'button' | 'submit'; href?: string; download?: string | boolean;
}) {
  const cls = `btn btn-${kind} btn-${size}`;
  const inner = (
    <>
      {icon ? <Icon name={icon} size={size === 'sm' ? 14 : 16} /> : null}
      {children ? <span>{children}</span> : null}
      {iconRight ? <Icon name={iconRight} size={size === 'sm' ? 14 : 16} /> : null}
    </>
  );
  if (href) {
    return (
      <a className={cls} href={href} title={title} download={download === true ? '' : download || undefined} aria-disabled={disabled}>
        {inner}
      </a>
    );
  }
  return (
    <button type={type} className={cls} onClick={onClick} disabled={disabled} title={title}>
      {inner}
    </button>
  );
}

export function Empty({ icon, title, desc, children }: { icon: string; title: string; desc?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={20} />
      <div className="empty-t">{title}</div>
      {desc ? <div className="empty-d">{desc}</div> : null}
      {children}
    </div>
  );
}

export function fmtBytes(n: number): string {
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(2)} MB`;
  if (n >= 1 << 10) return `${(n / (1 << 10)).toFixed(1)} KB`;
  return `${n} B`;
}

export function shortSha(s: string, n = 8): string {
  return s.length > 2 * n ? `${s.slice(0, n)}…${s.slice(-6)}` : s;
}

/** Page-level sub tabs (Step 4 / Step 5 / workflow pages). */
export function SubTabs<T extends string>({
  value, options, onChange, ariaLabel,
}: { value: T; options: { value: T; label: ReactNode; badge?: ReactNode }[]; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div className="subtabs" role="tablist" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" data-tab={o.value} aria-selected={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
          {o.badge ? <span className="subtabs-b">{o.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}
