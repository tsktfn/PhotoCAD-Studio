import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Pill } from './ui';
import { LINE_CN, STATUS_META, type Confirmation, type ConfirmationOption, type ConfirmationStatus, type Decision } from '../lib/confirmation';

/** Status chip shared by every confirmation surface (tactile modal, pipeline gate box, sketch / mechanical cards). */
export function ConfirmationStatusPill({ status, title }: { status: ConfirmationStatus; title?: string }) {
  const m = STATUS_META[status];
  return (
    <Pill tone={m.tone} icon={m.icon} title={title ?? m.hint}>
      {m.cn} <span className="mono cs-token">{status}</span>
    </Pill>
  );
}

/** One component for every human confirmation card, whichever contract it wraps (photocad_studio.confirmation/1).
 *  `onDecide` receives the same three decisions on both product lines: confirm the default, override with another
 *  option, or reject them all. Without `onDecide` the card is read-only (e.g. an interface preview). */
export function ConfirmationCard({
  model, onDecide, onReset, busy = false, defaultLabel = '推荐', renderOption, children, footnote, disabledReason,
}: {
  model: Confirmation;
  onDecide?: (d: Decision) => void;
  onReset?: () => void;
  busy?: boolean;
  defaultLabel?: string;
  renderOption?: (o: ConfirmationOption) => ReactNode;
  children?: ReactNode;
  footnote?: ReactNode;
  disabledReason?: string;
}) {
  const [sel, setSel] = useState<string | null>(model.chosen_option ?? model.default_option);
  useEffect(() => setSel(model.chosen_option ?? model.default_option), [model.confirmation_id, model.chosen_option, model.default_option]);
  const open = model.status === 'pending_user';
  const interactive = open && !!onDecide && !busy;
  const def = model.options.find((o) => o.option_id === model.default_option);

  return (
    <section className={`cc cc-${model.status}`} aria-label={`确认卡片 ${model.confirmation_id}`}>
      <header className="cc-h">
        <div className="cc-meta">
          <span className="cc-line">{LINE_CN[model.line]}</span>
          <span className="mono t-dim">{model.source_contract}</span>
        </div>
        <ConfirmationStatusPill status={model.status} />
      </header>
      <h3 className="cc-q">{model.question_zh}</h3>
      <div className="cc-sub mono t-dim">
        {model.subject} · {model.blocking ? '未决前阻断下游导出' : '不阻断流水线（保持安全默认）'}
      </div>
      {children}
      <ul className="cc-opts" role="radiogroup" aria-label="候选项">
        {model.options.map((o) => {
          const isDef = o.option_id === model.default_option;
          const isChosen = o.option_id === model.chosen_option;
          const isSel = open ? sel === o.option_id : isChosen;
          return (
            <li key={o.option_id}>
              <button
                type="button"
                role="radio"
                aria-checked={isSel}
                className={`cc-opt ${isSel ? 'sel' : ''} ${isChosen ? 'chosen' : ''} ${!open && !isChosen ? 'dim' : ''}`}
                onClick={() => interactive && setSel(o.option_id)}
                disabled={!interactive}
              >
                <span className="cc-radio" aria-hidden />
                <span className="cc-opt-b">
                  <span className="cc-opt-l">
                    <span className="mono cc-opt-id">{o.option_id}</span>
                    {o.label_zh}
                    {isDef ? <span className="cc-def">{defaultLabel}</span> : null}
                    {isChosen ? <span className="cc-chosen"><Icon name="check" size={11} />已选</span> : null}
                  </span>
                  {o.detail_zh ? <span className="cc-opt-d">{o.detail_zh}</span> : null}
                  {renderOption ? renderOption(o) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <footer className="cc-act">
        {open ? (
          onDecide ? (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onDecide({ decision: 'confirm' })}>
                <Icon name="check" size={14} />
                确认{defaultLabel} {def ? <span className="mono">{def.option_id}</span> : null}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || !sel || sel === model.default_option}
                onClick={() => sel && onDecide({ decision: 'override', option_id: sel })}
                title={sel === model.default_option ? '先在上方选中另一个候选项' : undefined}
              >
                <Icon name="refresh" size={14} />
                改选 {sel && sel !== model.default_option ? <span className="mono">{sel}</span> : '其他项'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm cc-reject" disabled={busy} onClick={() => onDecide({ decision: 'reject' })}>
                <Icon name="x" size={14} />
                全部驳回
              </button>
              {busy ? <span className="spinner" /> : null}
            </>
          ) : (
            <span className="cc-ro">
              <Icon name="lock" size={13} /> {disabledReason ?? '只读预览：接入后由审核人在此确认'}
            </span>
          )
        ) : (
          <>
            <span className={`cc-done t-${STATUS_META[model.status].tone === 'info' ? 'info' : STATUS_META[model.status].tone}`}>
              <Icon name={STATUS_META[model.status].icon} size={14} /> {STATUS_META[model.status].hint}
            </span>
            {onReset ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
                重新审核
              </button>
            ) : null}
          </>
        )}
      </footer>
      <div className="cc-foot mono">
        <span>{model.confirmation_id}</span>
        <span>source_status={model.source_status}</span>
        {model.receipt_ref ? <span>receipt={model.receipt_ref}</span> : null}
        {footnote}
      </div>
    </section>
  );
}
