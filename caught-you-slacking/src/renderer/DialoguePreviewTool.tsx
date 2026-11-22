import React, { useState } from 'react';
import {
  MessageSquare, Sparkles, Sliders, ShieldCheck, CheckCircle2,
  AlertTriangle, RotateCcw, Shuffle, Eye, ExternalLink, Terminal, GitBranch
} from 'lucide-react';
import { SCOUT_FULL_CATALOGUE } from '../shared/content_catalogue.js';
import { validateScoutContent } from '../shared/content_schema.js';
import { selectScoutDialogue } from '../main/engines/scout_selector.js';

const isDev = typeof process !== 'undefined' && Boolean(process.env && process.env.NODE_ENV !== 'production');

/**
 * Dev-Only Scout Dialogue Preview & Simulation Tool (P1.9).
 * Under production builds (isDev === false), this component returns null
 * and is completely absent from user-facing production builds.
 */
export function DialoguePreviewTool() {
  if (!isDev) {
    return null;
  }

  return <DevOnlyPreviewInner />;
}

function DevOnlyPreviewInner() {
  const [trigger, setTrigger] = useState('welcome');
  const [style, setStyle] = useState('supportive');
  const [level, setLevel] = useState(1);
  const [timeOfDay, setTimeOfDay] = useState<'morning' | 'afternoon' | 'evening' | 'night' | 'work_hours' | 'quiet_hours'>('morning');
  const [name, setName] = useState('Alex');
  const [taskTitle, setTaskTitle] = useState('Draft Project Architecture');
  const [goal, setGoal] = useState('Ship Milestone 1');
  const [p3SocialEnabled, setP3SocialEnabled] = useState(false);
  const [seed, setSeed] = useState<number>(42);
  const [currentBranchId, setCurrentBranchId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'simulator' | 'catalogue' | 'validator'>('simulator');

  const validation = validateScoutContent(SCOUT_FULL_CATALOGUE);

  // Derive all unique triggers
  const triggers = Array.from(new Set(SCOUT_FULL_CATALOGUE.map(i => i.trigger))).sort();

  // If a branch is selected, simulate from that specific dialogue item
  const simulated = currentBranchId
    ? (() => {
        const item = SCOUT_FULL_CATALOGUE.find(i => i.id === currentBranchId);
        if (!item) return null;
        return selectScoutDialogue({
          catalogue: [item],
          trigger: item.trigger,
          style,
          level,
          timeOfDay,
          vars: { name, taskTitle, goal },
          seed,
          includeFeatureFlags: p3SocialEnabled ? ['p3_social'] : []
        });
      })()
    : selectScoutDialogue({
        catalogue: SCOUT_FULL_CATALOGUE,
        trigger,
        style,
        level,
        timeOfDay,
        vars: { name, taskTitle, goal },
        seed,
        includeFeatureFlags: p3SocialEnabled ? ['p3_social'] : []
      });

  return (
    <div className="panel p1-review-step" style={{ border: '2px dashed var(--accent)', background: 'rgba(255, 215, 0, 0.03)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Terminal size={20} color="var(--accent)" />
          <div>
            <div className="eyebrow" style={{ color: 'var(--accent)' }}>DEVELOPER-ONLY TOOLING · P1.9</div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Scout Dialogue Catalogue & Simulator</h2>
          </div>
        </div>
        <div className="p1-filter-row" style={{ margin: 0 }}>
          <button
            type="button"
            className={`p1-day-btn ${activeTab === 'simulator' ? 'selected' : ''}`}
            onClick={() => setActiveTab('simulator')}
          >
            <Shuffle size={14} /> Simulator
          </button>
          <button
            type="button"
            className={`p1-day-btn ${activeTab === 'catalogue' ? 'selected' : ''}`}
            onClick={() => setActiveTab('catalogue')}
          >
            <Eye size={14} /> Catalogue ({SCOUT_FULL_CATALOGUE.length})
          </button>
          <button
            type="button"
            className={`p1-day-btn ${activeTab === 'validator' ? 'selected' : ''}`}
            onClick={() => setActiveTab('validator')}
          >
            <ShieldCheck size={14} /> Validator ({validation.valid ? 'PASS' : 'FAIL'})
          </button>
        </div>
      </div>

      {activeTab === 'simulator' && (
        <div>
          {/* Controls Bar */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 16 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 4 }}>TRIGGER EVENT</label>
              <select
                value={trigger}
                onChange={e => {
                  setTrigger(e.target.value);
                  setCurrentBranchId(null);
                }}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6 }}
              >
                {triggers.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 4 }}>COMMUNICATION STYLE</label>
              <select
                value={style}
                onChange={e => setStyle(e.target.value)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6 }}
              >
                <option value="supportive">Supportive (Default)</option>
                <option value="gentle">Gentle</option>
                <option value="direct">Direct</option>
                <option value="concise">Concise</option>
                <option value="playful">Playful 🐾</option>
                <option value="quiet">Quiet</option>
                <option value="curious">Curious</option>
                <option value="cheeky">Cheeky 😉</option>
              </select>
            </div>

            <div>
              <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 4 }}>RELATIONSHIP LEVEL ({level})</label>
              <input
                type="range"
                min={1}
                max={5}
                value={level}
                onChange={e => setLevel(Number(e.target.value))}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 4 }}>TIME OF DAY</label>
              <select
                value={timeOfDay}
                onChange={e => setTimeOfDay(e.target.value as any)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6 }}
              >
                <option value="morning">Morning</option>
                <option value="afternoon">Afternoon</option>
                <option value="evening">Evening</option>
                <option value="night">Night</option>
              </select>
            </div>

            <div>
              <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 4 }}>SEED RANDOMNESS</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="number"
                  value={seed}
                  onChange={e => setSeed(Number(e.target.value) || 0)}
                  style={{ width: 80, padding: '6px 8px', borderRadius: 6 }}
                />
                <button
                  type="button"
                  className="button button-light"
                  onClick={() => setSeed(Math.floor(Math.random() * 100000))}
                  style={{ padding: '4px 10px' }}
                >
                  <Shuffle size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* Placeholders & Flags */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16, alignItems: 'center' }}>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>{'{name}'}:</span>
              <input value={name} onChange={e => setName(e.target.value)} style={{ width: 90, padding: '4px 6px' }} />
            </label>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>{'{taskTitle}'}:</span>
              <input value={taskTitle} onChange={e => setTaskTitle(e.target.value)} style={{ width: 140, padding: '4px 6px' }} />
            </label>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>{'{goal}'}:</span>
              <input value={goal} onChange={e => setGoal(e.target.value)} style={{ width: 120, padding: '4px 6px' }} />
            </label>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
              <input
                type="checkbox"
                checked={p3SocialEnabled}
                onChange={e => setP3SocialEnabled(e.target.checked)}
              />
              <span style={{ color: p3SocialEnabled ? 'var(--accent)' : 'inherit' }}>
                Include P3 Social (Feature-Flagged)
              </span>
            </label>
          </div>

          {/* Simulated Scout Dialogue Output Card */}
          {simulated ? (
            <div className="panel" style={{ background: 'var(--card-bg)', border: '1px solid var(--accent)', padding: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span className="p1-unlock-badge" style={{ background: 'rgba(255, 215, 0, 0.15)', color: 'var(--accent)' }}>
                      {simulated.dialogueId}
                    </span>
                    <span className="p1-unlock-badge" style={{ background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8' }}>
                      Expression: {simulated.expression}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                      i18nKey: <code>{simulated.i18nKey}</code>
                    </span>
                  </div>
                  <h3 style={{ margin: '6px 0 2px', fontSize: 16 }}>{simulated.title}</h3>
                </div>
                {currentBranchId && (
                  <button
                    type="button"
                    className="button button-light"
                    onClick={() => setCurrentBranchId(null)}
                    style={{ fontSize: 11 }}
                  >
                    <RotateCcw size={12} /> Reset to trigger
                  </button>
                )}
              </div>

              <p style={{ fontSize: 14, lineHeight: 1.5, margin: '0 0 16px', color: 'var(--text)' }}>
                {simulated.message}
              </p>

              {simulated.choices && simulated.choices.length > 0 && (
                <div>
                  <div style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 600, marginBottom: 8 }}>
                    Branching Choices / Actions:
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {simulated.choices.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        className="button button-light"
                        onClick={() => {
                          if (c.nextDialogueId) {
                            setCurrentBranchId(c.nextDialogueId);
                          }
                        }}
                        style={{ textAlign: 'left', borderColor: c.nextDialogueId ? 'var(--accent)' : undefined }}
                      >
                        <div>
                          <strong>{c.title}</strong>
                          {c.nextDialogueId && (
                            <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--accent)' }}>
                              <GitBranch size={10} style={{ display: 'inline', marginRight: 2 }} />
                              Branch: {c.nextDialogueId}
                            </span>
                          )}
                        </div>
                        {c.detail && <small style={{ display: 'block', color: 'var(--muted)', fontSize: 10 }}>{c.detail}</small>}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p0-note">No dialogue found matching the current filters.</div>
          )}
        </div>
      )}

      {activeTab === 'catalogue' && (
        <div style={{ maxHeight: 420, overflowY: 'auto' }}>
          <table className="p1-accessible-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Trigger</th>
                <th>Expression</th>
                <th>Title Template</th>
                <th>Flag</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {SCOUT_FULL_CATALOGUE.map(item => (
                <tr key={item.id}>
                  <td><code>{item.id}</code></td>
                  <td><strong>{item.trigger}</strong></td>
                  <td>{item.expression}</td>
                  <td>{item.title}</td>
                  <td>{item.featureFlag ? <span style={{ color: 'var(--accent)' }}>{item.featureFlag}</span> : '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="button button-light"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => {
                        setTrigger(item.trigger);
                        setCurrentBranchId(item.id);
                        setActiveTab('simulator');
                      }}
                    >
                      Simulate
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'validator' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            {validation.valid ? (
              <div style={{ color: '#22c55e', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <CheckCircle2 size={18} />
                Content Catalogue Validation Passed (0 errors across {validation.itemCount} items)
              </div>
            ) : (
              <div style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <AlertTriangle size={18} />
                Validation Failed ({validation.errors.length} errors found)
              </div>
            )}
          </div>

          {validation.errors.length > 0 && (
            <div className="error-banner" style={{ marginBottom: 12 }}>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {validation.errors.map((e, idx) => (
                  <li key={idx}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="p0-note">
            <ShieldCheck size={16} />
            Checked: Global ID uniqueness, valid expressions, valid actions, dead branching detection,
            placeholder conformity ({'{name}'}, {'{goal}'}, {'{taskTitle}'}, {'{minutes}'}, {'{milestoneTitle}'}, {'{workspaceName}'}),
            and banned phrase filter (zero shame, guilt, or medical diagnostic claims).
          </div>
        </div>
      )}
    </div>
  );
}
