import React, { useEffect, useState } from 'react';
import {
  ShieldCheck, HelpCircle, EyeOff, RotateCcw, Check, Sparkles, Clock, Target,
  Compass, Coffee, Award, Sliders, ToggleLeft, ToggleRight, CheckCircle2,
  AlertCircle, History, X, ChevronDown, ChevronUp, ArrowRight, Laptop
} from 'lucide-react';
import type {
  AdaptationCentreData,
  AdaptationHistoryEntry,
  AdaptationSuggestion,
  DerivedInsight,
  InsightType
} from '../shared/types.js';
import { announce } from './accessibility.js';

export function AdaptationCentre({ onNavigateToProfile }: { onNavigateToProfile?: () => void }) {
  const [data, setData] = useState<AdaptationCentreData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [expandedWhyId, setExpandedWhyId] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await window.cys.p1GetAdaptationCentre();
      setData(res);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load adaptation data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleToggleAdaptation = async (enabled: boolean) => {
    setBusy(true);
    try {
      const updated = await window.cys.p1SetAdaptationEnabled(enabled);
      setData(updated);
      const notice = enabled ? 'Adaptation suggestions enabled' : 'Adaptation suggestions turned off';
      setMessage(notice);
      announce(notice, 'polite');
      setTimeout(() => setMessage(''), 3500);
    } catch (e) {
      setError('Could not update adaptation setting.');
    } finally {
      setBusy(false);
    }
  };

  const handleHideInsight = async (insightId: string) => {
    setBusy(true);
    try {
      const updated = await window.cys.p1HideInsight(insightId);
      setData(updated);
      setMessage('Insight hidden.');
      announce('Insight hidden from view', 'polite');
      setTimeout(() => setMessage(''), 3000);
    } catch {
      setError('Could not hide insight.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreAllHidden = async () => {
    setBusy(true);
    try {
      const updated = await window.cys.p1RestoreAllHiddenInsights();
      setData(updated);
      setMessage('All hidden insights restored.');
      announce('Restored all hidden insights', 'polite');
      setTimeout(() => setMessage(''), 3000);
    } catch {
      setError('Could not restore insights.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableType = async (type: InsightType) => {
    setBusy(true);
    try {
      const updated = await window.cys.p1DisableInsightType(type);
      setData(updated);
      setMessage(`Turned off insights for ${type}.`);
      announce(`Turned off ${type} insights`, 'polite');
      setTimeout(() => setMessage(''), 3000);
    } catch {
      setError(`Could not disable ${type} insights.`);
    } finally {
      setBusy(false);
    }
  };

  const handleEnableType = async (type: string) => {
    setBusy(true);
    try {
      const updated = await window.cys.p1EnableInsightType(type);
      setData(updated);
      setMessage(`Re-enabled insights for ${type}.`);
      announce(`Re-enabled ${type} insights`, 'polite');
      setTimeout(() => setMessage(''), 3000);
    } catch {
      setError(`Could not enable ${type} insights.`);
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptSuggestion = async (suggestionId: string) => {
    setBusy(true);
    setError('');
    try {
      const updated = await window.cys.p1AcceptSuggestion(suggestionId);
      setData(updated);
      setMessage('Suggestion accepted and default updated! You can revert this change anytime below.');
      announce('Suggestion accepted and default setting updated', 'polite');
      setTimeout(() => setMessage(''), 4500);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not accept suggestion.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevertSuggestion = async (historyId: string) => {
    setBusy(true);
    setError('');
    try {
      const updated = await window.cys.p1RevertSuggestion(historyId);
      setData(updated);
      setMessage('Setting reverted to previous value.');
      announce('Adaptation setting reverted to previous value', 'polite');
      setTimeout(() => setMessage(''), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not revert adaptation.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return <div className="panel" style={{ padding: '32px', textAlign: 'center' }}>Loading Profile & Adaptation Centre…</div>;
  }

  if (!data) {
    return (
      <div className="panel" style={{ padding: '24px' }}>
        <p className="error-banner">{error || 'Unable to load adaptation data.'}</p>
        <button className="button button-dark" onClick={() => void loadData()}>Retry</button>
      </div>
    );
  }

  const { entered, measured, insights, suggestions, adaptationEnabled, hiddenInsightIds, disabledInsightTypes, history } = data;

  return (
    <div className="adaptation-centre" style={{ display: 'grid', gap: '18px' }}>
      {error && <div className="error-banner">{error}</div>}
      {message && (
        <div className="p1-due-banner" style={{ background: 'rgba(135,201,158,0.15)', borderColor: '#87c99e' }}>
          <CheckCircle2 size={16} style={{ color: '#87c99e' }} />
          <span style={{ color: '#c9ebd3', fontSize: '13px' }}>{message}</span>
        </div>
      )}

      {/* Global Adaptation Control Header */}
      <section className="panel" style={{ borderLeft: '4px solid var(--gold, #d6a84b)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div className="eyebrow">P1.8 · TRANSPARENT ADAPTATION CENTRE</div>
            <h2 style={{ margin: '4px 0 6px', fontSize: '20px', color: '#fce4a6' }}>
              What Scout Knows & How It Behaves
            </h2>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', maxWidth: '640px', lineHeight: 1.5 }}>
              Scout only knows what you entered or what is measured locally. All adaptations use deterministic arithmetic rules with strict minimum sample sizes. Scout never infers health conditions, psychiatric traits, or personal productivity scores.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: adaptationEnabled ? '#ffd477' : 'var(--muted)' }}>
              {adaptationEnabled ? 'Adaptation Active' : 'Adaptation Off'}
            </span>
            <button
              type="button"
              className={`button ${adaptationEnabled ? 'button-dark' : 'button-light'}`}
              style={{ fontSize: '12px', padding: '6px 14px' }}
              onClick={() => void handleToggleAdaptation(!adaptationEnabled)}
              disabled={busy}
              aria-label={adaptationEnabled ? 'Turn off adaptation suggestions' : 'Turn on adaptation suggestions'}
            >
              {adaptationEnabled ? <Sliders size={14} /> : <ToggleLeft size={14} />}
              <span>{adaptationEnabled ? 'Global Switch: ON' : 'Global Switch: OFF'}</span>
            </button>
          </div>
        </div>

        {!adaptationEnabled && (
          <div style={{ marginTop: '14px', padding: '10px 14px', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.08)', fontSize: '12px', color: 'var(--muted)' }}>
            ⚠️ <b>Adaptation is turned off.</b> Scout will not propose duration shifts or pacing adjustments. Your manual preferences are strictly maintained.
          </div>
        )}
      </section>

      {/* SECTION 1: ENTERED (Things you typed) */}
      <section className="panel" aria-labelledby="section-entered-heading">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">1. ENTERED DATA</div>
            <h3 id="section-entered-heading">What you explicitly told Scout</h3>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
              Values you configured in your Profile, onboarding, or Scout memory approvals.
            </p>
          </div>
          {onNavigateToProfile && (
            <button
              type="button"
              className="button button-light"
              style={{ fontSize: '11px', padding: '4px 10px' }}
              onClick={onNavigateToProfile}
            >
              Edit Profile
            </button>
          )}
        </div>

        <div className="p1-weekly-stats-grid" style={{ marginTop: '12px' }}>
          <div className="p1-stat-card">
            <span>Identity & Goal</span>
            <strong style={{ fontSize: '16px' }}>{entered.preferredName}</strong>
            <small style={{ marginTop: '4px' }}>
              Role: <b>{entered.userType}</b> · Goal: {entered.currentGoal ? `"${entered.currentGoal}"` : 'None set'}
            </small>
          </div>

          <div className="p1-stat-card">
            <span>Work Schedule</span>
            <strong style={{ fontSize: '16px' }}>{entered.workSchedule.start} – {entered.workSchedule.end}</strong>
            <small style={{ marginTop: '4px' }}>
              Timezone: <b>{entered.workSchedule.timezone}</b> · Working days: {entered.workSchedule.workingDays.length} days/week
            </small>
          </div>

          <div className="p1-stat-card">
            <span>Configured Rhythm</span>
            <strong style={{ fontSize: '16px' }}>{entered.defaultFocusMinutes}m Focus / {entered.defaultBreakMinutes}m Break</strong>
            <small style={{ marginTop: '4px' }}>
              Rhythm style: <b>{entered.preferredRhythm}</b> · Quiet hours: {entered.quietHours.start} – {entered.quietHours.end}
            </small>
          </div>

          <div className="p1-stat-card">
            <span>Scout Interaction</span>
            <strong style={{ fontSize: '16px' }}>{entered.communicationStyle}</strong>
            <small style={{ marginTop: '4px' }}>
              Frequency: <b>{entered.interactionFrequency}</b> · Approved memories: <b>{entered.approvedMemoriesCount}</b> · Rituals: <b>{entered.configuredRitualsCount}</b>
            </small>
          </div>
        </div>
      </section>

      {/* SECTION 2: MEASURED (Counts and totals from local records) */}
      <section className="panel" aria-labelledby="section-measured-heading">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">2. MEASURED DATA</div>
            <h3 id="section-measured-heading">Counts and totals from local records</h3>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
              Computed directly from your local SQLite database on this device.
            </p>
          </div>
          <span className="p0-count">{measured.completedSessions} completed sessions</span>
        </div>

        <div className="p1-weekly-stats-grid" style={{ marginTop: '12px' }}>
          <div className="p1-stat-card">
            <span>Focus duration</span>
            <strong>{measured.averageFocusMinutes}m avg</strong>
            <small>
              Median: <b>{measured.medianFocusMinutes}m</b> · Total sessions: <b>{measured.completedSessions}</b> finished ({measured.totalSessions} started)
            </small>
          </div>

          <div className="p1-stat-card">
            <span>Time of day distribution</span>
            <strong>{measured.morningCompletedSessions} morning / {measured.afternoonCompletedSessions} afternoon</strong>
            <small>
              Completed sessions starting before 12:00 vs 12:00 or later in your local timezone.
            </small>
          </div>

          <div className="p1-stat-card">
            <span>Rest breaks</span>
            <strong>{measured.breakCompletionRate}% completed</strong>
            <small>
              <b>{measured.completedBreaks}</b> of <b>{measured.totalBreaks}</b> started breaks finished · Average break: <b>{measured.averageBreakMinutes}m</b>
            </small>
          </div>

          <div className="p1-stat-card">
            <span>Anchors & missions</span>
            <strong style={{ fontSize: '16px' }}>
              {measured.topWorkspace ? `${measured.topWorkspace.name} (${measured.topWorkspace.runs} runs)` : 'No workspace runs'}
            </strong>
            <small>
              Top app: <b>{measured.topProductiveApp?.appName || 'None'}</b> ({measured.topProductiveApp?.durationMinutes || 0}m) · Missions: <b>{measured.missionsCompleted}/{measured.missionsPlanned}</b>
            </small>
          </div>
        </div>
      </section>

      {/* SECTION 3: DERIVED INSIGHTS & ADAPTATION SUGGESTIONS */}
      <section className="panel" aria-labelledby="section-insights-heading">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">3. DERIVED INSIGHTS & SUGGESTIONS</div>
            <h3 id="section-insights-heading">Deterministic rules over measured data</h3>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
              Transparent mathematical rules with strict minimum sample sizes. Suggestions are never auto-applied.
            </p>
          </div>
          <span className="p0-count">{insights.length} active insight{insights.length === 1 ? '' : 's'}</span>
        </div>

        {/* Insight Cards List */}
        {insights.length > 0 ? (
          <div style={{ display: 'grid', gap: '14px', marginTop: '14px' }}>
            {insights.map(insight => {
              const isWhyExpanded = expandedWhyId === insight.id;

              return (
                <div
                  key={insight.id}
                  className="p1-basecamp-card"
                  style={{
                    background: '#121630',
                    border: '1px solid #30375a',
                    padding: '16px',
                    borderRadius: '12px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="category-tag productive" style={{ textTransform: 'uppercase', fontSize: '10px' }}>
                          {insight.type}
                        </span>
                        <h4 style={{ margin: 0, fontSize: '15px', color: '#fce4a6' }}>{insight.title}</h4>
                      </div>
                      <p style={{ margin: '6px 0 8px', fontSize: '13px', color: '#e5eaf8' }}>
                        {insight.summary}
                      </p>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="button button-light"
                        style={{ fontSize: '11px', padding: '4px 8px' }}
                        onClick={() => setExpandedWhyId(isWhyExpanded ? null : insight.id)}
                        aria-expanded={isWhyExpanded}
                      >
                        <HelpCircle size={12} /> Why am I seeing this?
                      </button>
                      <button
                        type="button"
                        className="button button-light"
                        style={{ fontSize: '11px', padding: '4px 8px' }}
                        onClick={() => void handleHideInsight(insight.id)}
                        title="Hide this single insight"
                      >
                        <EyeOff size={12} /> Not useful
                      </button>
                      <button
                        type="button"
                        className="button button-light"
                        style={{ fontSize: '11px', padding: '4px 8px' }}
                        onClick={() => void handleDisableType(insight.type)}
                        title={`Turn off all ${insight.type} insights`}
                      >
                        Turn off {insight.type}
                      </button>
                    </div>
                  </div>

                  {/* Evidence pill */}
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--muted)', background: 'rgba(255,255,255,0.02)', padding: '8px 12px', borderRadius: '6px', margin: '8px 0' }}>
                    <span><b>Evidence:</b> {insight.evidence.metric}: <span style={{ color: '#ffd477' }}>{insight.evidence.value}</span></span>
                    <span>•</span>
                    <span><b>Sample size:</b> {insight.evidence.sampleSize}</span>
                    <span>•</span>
                    <span><b>Threshold:</b> {insight.evidence.threshold}</span>
                  </div>

                  {/* "Why am I seeing this?" Expanded Explanation */}
                  {isWhyExpanded && (
                    <div style={{ padding: '12px 14px', background: '#0e1124', borderRadius: '8px', border: '1px solid #363e63', marginTop: '8px', fontSize: '12px', lineHeight: 1.5 }}>
                      <strong style={{ color: '#fce4a6', display: 'block', marginBottom: '4px' }}>
                        Deterministic Rule & Origin:
                      </strong>
                      <p style={{ margin: '0 0 8px', color: '#c5cee8' }}>
                        {insight.rule}
                      </p>
                      <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                        {insight.whyAmISeeingThis}
                      </p>
                    </div>
                  )}

                  {/* Suggestion Card (if insight has actionable adaptation suggestion) */}
                  {insight.hasSuggestion && insight.suggestion && (
                    <div
                      style={{
                        marginTop: '12px',
                        padding: '12px 16px',
                        background: 'rgba(214, 168, 75, 0.08)',
                        border: '1px solid rgba(214, 168, 75, 0.35)',
                        borderRadius: '10px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '12px'
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#ffd477', fontSize: '12px', fontWeight: 600 }}>
                          <Sparkles size={14} /> ADAPTATION SUGGESTION
                        </div>
                        <strong style={{ fontSize: '13px', color: '#fff', display: 'block', margin: '2px 0' }}>
                          {insight.suggestion.title}
                        </strong>
                        <p style={{ margin: 0, fontSize: '11px', color: '#cfd6ed' }}>
                          {insight.suggestion.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        className="button button-dark"
                        style={{ fontSize: '11px', padding: '6px 12px' }}
                        disabled={busy}
                        onClick={() => void handleAcceptSuggestion(insight.suggestion!.id)}
                      >
                        <Check size={13} /> Accept & Update Default
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-state" style={{ padding: '28px', textAlign: 'center', margin: '12px 0' }}>
            <Compass size={28} style={{ color: 'var(--gold, #d6a84b)', margin: '0 auto 8px' }} />
            <strong>No active derived insights yet</strong>
            <p style={{ maxWidth: '480px', margin: '4px auto 0', fontSize: '12px', color: 'var(--muted)', lineHeight: 1.5 }}>
              Scout requires verified minimum sample sizes before deriving insights (e.g. at least 10 completed sessions for morning/afternoon momentum, 8 sessions for duration sweetspots). Keep showing up and insights will appear here transparently.
            </p>
          </div>
        )}

        {/* Adaptation Log & Reversibility History */}
        <div style={{ marginTop: '24px', paddingTop: '16px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <h4 style={{ margin: 0, fontSize: '13px', color: '#fce4a6', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <History size={14} /> Adaptation History & Reversibility Log ({history.length})
            </h4>
            <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
              All accepted changes are logged and reversible
            </span>
          </div>

          {history.length > 0 ? (
            <div style={{ display: 'grid', gap: '6px' }}>
              {history.map(item => (
                <div
                  key={item.id}
                  className="p0-task-row"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: '#0d1024',
                    border: '1px solid #232948'
                  }}
                >
                  <div>
                    <strong style={{ fontSize: '12px', color: '#fff' }}>
                      {item.setting}: {item.oldValue} → <span style={{ color: '#ffd477' }}>{item.newValue}</span>
                    </strong>
                    <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '2px' }}>
                      Applied {new Date(item.appliedAt).toLocaleDateString()}
                      {item.revertedAt && (
                        <span style={{ color: '#ff8a8a', marginLeft: '6px' }}>
                          (Reverted {new Date(item.revertedAt).toLocaleDateString()})
                        </span>
                      )}
                    </div>
                  </div>

                  {!item.revertedAt ? (
                    <button
                      type="button"
                      className="button button-light"
                      style={{ fontSize: '11px', padding: '3px 8px' }}
                      disabled={busy}
                      onClick={() => void handleRevertSuggestion(item.id)}
                      title={`Revert ${item.setting} back to ${item.oldValue}`}
                    >
                      <RotateCcw size={12} /> Revert
                    </button>
                  ) : (
                    <span className="category-tag neutral" style={{ fontSize: '10px' }}>
                      Reverted
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="small-muted" style={{ margin: '6px 0 0' }}>
              No adaptation changes have been accepted yet. When you accept a suggestion, it will appear here with an instant 1-click revert option.
            </p>
          )}
        </div>

        {/* Hidden Insights & Disabled Types Manager */}
        {(hiddenInsightIds.length > 0 || disabledInsightTypes.length > 0) && (
          <div style={{ marginTop: '16px', padding: '12px', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                Preferences: {hiddenInsightIds.length} insight{hiddenInsightIds.length === 1 ? '' : 's'} hidden · {disabledInsightTypes.length} type{disabledInsightTypes.length === 1 ? '' : 's'} turned off
              </span>
              <div style={{ display: 'flex', gap: '6px' }}>
                {hiddenInsightIds.length > 0 && (
                  <button
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '3px 8px' }}
                    onClick={() => void handleRestoreAllHidden()}
                    disabled={busy}
                  >
                    Restore {hiddenInsightIds.length} hidden insight{hiddenInsightIds.length === 1 ? '' : 's'}
                  </button>
                )}
                {disabledInsightTypes.map(t => (
                  <button
                    key={t}
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '3px 8px' }}
                    onClick={() => void handleEnableType(t)}
                    disabled={busy}
                  >
                    Re-enable {t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Tone & Ethics Guarantee */}
      <div className="p1-note" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', fontSize: '11px', color: 'var(--muted)' }}>
        <ShieldCheck size={16} style={{ color: 'var(--gold, #d6a84b)', flexShrink: 0 }} />
        <span>
          <b>Local deterministic guarantee:</b> Insights are evaluated offline using simple transparent math. Minimum sample sizes prevent premature assumptions. Scout will never judge your worth, diagnose conditions, or apply changes without your permission.
        </span>
      </div>
    </div>
  );
}
