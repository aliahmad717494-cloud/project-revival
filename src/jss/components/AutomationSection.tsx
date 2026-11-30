// @ts-nocheck
/**
 * Automation section (Track S4, H3-1,8,9,10; S2 contract).
 *
 *   POST /api/v1/automation/plan        { user_email, goal } -> { ok, plan: { id, userEmail, goal, steps, status, createdAt } }
 *   POST/GET /api/v1/followups          { user_email, text, due_date?, contact? } -> rows { id, userEmail, text, dueDate, contact, done }
 *   POST/GET /api/v1/workflows          { user_email, name, trigger_event, action_type, trigger_match?, action_params? } -> rows { triggerEvent, actionType, enabled }
 *   POST/GET /api/v1/goals              { user_email, title, target (positive number), unit?, deadline? } -> rows { title, target, unit, progress (accumulated amount) }
 *   POST    /api/v1/goals/:id/progress { user_email, amount } — progress ACCUMULATES the amount
 *
 * HONESTY: approval checkpoints are visible before any external effect —
 * a plan does nothing until you tick approval and submit it. Steps that
 * need a device, an app or a key are labelled as such in the plan.
 */
import { useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { CalcPanel, CrudPanel, TabBar, type SectionProps } from './_shared/SectionKit';

/* Trigger/action vocabularies — must match server/lib/automation.js
   WORKFLOW_TRIGGERS / WORKFLOW_ACTIONS exactly (the server rejects
   anything else). */
const WORKFLOW_TRIGGERS = ['bill_due', 'birthday_soon', 'budget_over', 'time'];
const WORKFLOW_ACTIONS = ['remind', 'briefing-note'];

export interface AutomationSectionProps extends SectionProps {}

const TABS = ['Multi-step plan', 'Follow-ups', 'Workflows', 'Goals'];

export function AutomationSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: AutomationSectionProps) {
  const [tab, setTab] = useState('Multi-step plan');
  const email = userEmail ?? 'local@device.local';
  const q = `user_email=${encodeURIComponent(email)}`;
  const shared = { userEmail: email, baseUrl, csrfToken, fetchFn, skipInitialLoad };
  return (
    <section aria-label="Automation" data-testid="automation-section">
      <h2>Automation</h2>
      <p>Multi-step plans, follow-ups, workflows and goals. Nothing runs until you approve it.</p>
      <TabBar tabs={TABS} active={tab} onChange={setTab} />
      {tab === 'Multi-step plan' ? (
        <CalcPanel {...shared} title="Multi-step plan" description="Describe the goal — the server builds the steps."
          testId="automation-plan" url="/automation/plan" submitLabel="Create plan (approval required)"
          approvalNote="I approve this plan — it may run its steps."
          fields={[
            { key: 'goal', label: 'Goal', placeholder: 'Plan my morning: weather, prayer times, then a reminder' },
          ]}
          renderResult={(r: any) => (
            <div>
              <p>Plan: {String(r.plan?.goal ?? 'created')}</p>
              <p>Status: {String(r.plan?.status ?? 'awaiting approval')}</p>
              {Array.isArray(r.plan?.steps) && r.plan.steps.length > 0 ? (
                <ol>
                  {r.plan.steps.map((s: any, i: number) => <li key={i}>{String(typeof s === 'string' ? s : (s.title ?? s.step ?? JSON.stringify(s)))}</li>)}
                </ol>
              ) : null}
            </div>
          )} />
      ) : null}
      {tab === 'Follow-ups' ? (
        <CrudPanel {...shared} title="Follow-ups" testId="automation-follow-ups" listUrl={`/followups?${q}`} createUrl="/followups" listKey="followups" emptyText="No follow-ups scheduled."
          fields={[{ key: 'text', label: 'Follow up on' }, { key: 'due_date', label: 'When', type: 'date' }, { key: 'contact', label: 'Contact (optional)', placeholder: 'Name or number' }]}
          submitLabel="Add follow-up" deleteUrlPrefix="/followups" renderItem={(f: any) => `${f.text} — ${f.dueDate ?? ''}${f.contact ? ` (${f.contact})` : ''}${f.done ? ' — done' : ''}`} />
      ) : null}
      {tab === 'Workflows' ? (
        <CrudPanel {...shared} title="Workflows" testId="automation-workflows" listUrl={`/workflows?${q}`} createUrl="/workflows" listKey="workflows" emptyText="No workflows yet."
          fields={[
            { key: 'name', label: 'Workflow name' },
            { key: 'trigger_event', label: 'Trigger', type: 'select', options: WORKFLOW_TRIGGERS },
            { key: 'action_type', label: 'Action', type: 'select', options: WORKFLOW_ACTIONS },
          ]}
          submitLabel="Add workflow" deleteUrlPrefix="/workflows" renderItem={(wf: any) => `${wf.name} — trigger: ${wf.triggerEvent ?? ''} — action: ${wf.actionType ?? ''} — ${wf.enabled === false ? 'disabled' : 'enabled'}`} />
      ) : null}
      {tab === 'Goals' ? (
        <CrudPanel {...shared} title="Goals" testId="automation-goals" listUrl={`/goals?${q}`} createUrl="/goals" listKey="goals" emptyText="No goals yet."
          fields={[{ key: 'title', label: 'Goal' }, { key: 'target', label: 'Target', type: 'number', placeholder: '10' }, { key: 'unit', label: 'Unit (optional)', placeholder: 'books, km, …' }]}
          submitLabel="Add goal" deleteUrlPrefix="/goals"
          actions={[{ label: 'Log 10% progress', urlFor: (g: any) => `/goals/${encodeURIComponent(String(g.id))}/progress`, bodyFor: (g: any) => ({ amount: Math.max(1, Math.round(Number(g.target) * 0.1) || 1) }) }]}
          renderItem={(g: any) => `${g.title} — ${g.progress ?? 0}${g.unit ? ` ${g.unit}` : ''} of ${g.target}${g.unit ? ` ${g.unit}` : ''}`} />
      ) : null}
    </section>
  );
}

export default AutomationSection;
