import React, { useEffect, useState } from 'react';
import {
  BookHeart, CalendarCheck, Compass, HeartHandshake, Sparkles, Trophy, Plus, Pin,
  Trash2, Award, ShieldCheck, Heart, Clock3, Search, Tag, Check, Edit2, X, Eye,
  EyeOff, Lock, Unlock, ChevronDown, ChevronUp, Link as LinkIcon,
  Clock, Copy, ArrowUp, ArrowDown, CheckSquare, Square, AlertCircle, RefreshCw,
  Volume2, VolumeX, Mic, MicOff, Smile, Move, MapPin, RotateCcw, Tent, History,
  Calendar, ListTodo, Target, Coffee, TrendingUp, AlertTriangle, ArrowRight, Save, CheckCircle2,
  Download, ArrowLeft, SkipForward, Terminal
} from 'lucide-react';
import { DialoguePreviewTool } from './DialoguePreviewTool.js';
import type {
  P1State,
  P1JournalEntry,
  P1JournalKind,
  P1Ritual,
  P1RitualInput,
  P1RitualType,
  BasecampItem,
  BasecampItemCategory,
  WeeklyReviewMetrics,
  UnfinishedTaskSuggestion,
  WeeklyReviewRecord,
  SaveWeeklyReviewInput,
  FriendshipExplainer,
  MemoryType,
  ProposalStatus,
  ScoutPersonality,
  QueuedCelebration,
  BasecampLayoutItem,
  AdventurePathCamp
} from '../shared/types.js';
import { evaluateVoiceCapability } from '../shared/scout_animation.js';
import { ScoutFallbackAvatar } from './ScoutFallbackAvatar.js';

function parseTags(tagsJson: string): string[] {
  try {
    const parsed = JSON.parse(tagsJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

function JournalSection({ onStateUpdated }: { onStateUpdated: () => Promise<void> }) {
  // Query state
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | P1JournalKind>('all');
  const [memoryTypeFilter, setMemoryTypeFilter] = useState<'all' | MemoryType>('all');
  const [tagFilter, setTagFilter] = useState('');
  const [onlyApproved, setOnlyApproved] = useState(false);
  const [onlyMentionable, setOnlyMentionable] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState<'pinned' | 'newest' | 'oldest'>('pinned');

  // Data state
  const [items, setItems] = useState<P1JournalEntry[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Proposals state
  const [proposals, setProposals] = useState<P1JournalEntry[]>([]);
  const [proposalsLoading, setProposalsLoading] = useState(false);
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null);
  const [proposalEditTitle, setProposalEditTitle] = useState('');
  const [proposalEditBody, setProposalEditBody] = useState('');
  const [proposalEditType, setProposalEditType] = useState<MemoryType>('win');

  // Prompts & Recall state
  const [promptsList, setPromptsList] = useState<string[]>([]);
  const [showPrompts, setShowPrompts] = useState(false);
  const [recallPreview, setRecallPreview] = useState<{ hasRecall: boolean; message?: string; memory?: P1JournalEntry; template?: string } | null>(null);

  // Add form state
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newKind, setNewKind] = useState<P1JournalKind>('memory');
  const [newMemoryType, setNewMemoryType] = useState<MemoryType>('win');
  const [newTags, setNewTags] = useState('');
  const [newApproved, setNewApproved] = useState(true);
  const [newMayMention, setNewMayMention] = useState(true);
  const [newLinkedTask, setNewLinkedTask] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editKind, setEditKind] = useState<P1JournalKind>('note');
  const [editMemoryType, setEditMemoryType] = useState<MemoryType | null>(null);
  const [editTags, setEditTags] = useState('');
  const [editApproved, setEditApproved] = useState(false);
  const [editMayMention, setEditMayMention] = useState(false);

  // Detail view state
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchProposals = async () => {
    setProposalsLoading(true);
    try {
      const list = await window.cys.p1ListPendingMemoryProposals();
      setProposals(list);
    } catch {
      setProposals([]);
    } finally {
      setProposalsLoading(false);
    }
  };

  const fetchPrompts = async () => {
    try {
      const list = await window.cys.p1GetJournalPrompts();
      setPromptsList(list);
    } catch {
      setPromptsList([]);
    }
  };

  const fetchEntries = async (offset = 0, append = false) => {
    setLoading(true);
    setError('');
    try {
      const res = await window.cys.p1ListJournal({
        search: search.trim() || undefined,
        kind: kindFilter,
        memoryType: memoryTypeFilter !== 'all' ? memoryTypeFilter : undefined,
        tag: tagFilter.trim() || undefined,
        onlyApprovedMemories: onlyApproved || undefined,
        onlyMentionable: onlyMentionable || undefined,
        proposalStatus: 'approved',
        fromDate: fromDate ? new Date(fromDate).toISOString() : undefined,
        toDate: toDate ? new Date(toDate + 'T23:59:59.999Z').toISOString() : undefined,
        sortBy,
        limit: 15,
        offset
      });
      if (append) {
        setItems(prev => [...prev, ...res.items]);
      } else {
        setItems(res.items);
      }
      setTotalCount(res.totalCount);
      setHasMore(res.hasMore);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not fetch journal entries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchEntries(0, false);
    void fetchProposals();
    void fetchPrompts();
  }, [search, kindFilter, memoryTypeFilter, tagFilter, onlyApproved, onlyMentionable, fromDate, toDate, sortBy]);

  const handleKindSelect = (k: P1JournalKind) => {
    setNewKind(k);
    if (k === 'memory') {
      setNewApproved(true);
      setNewMayMention(true);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      const tags = newTags.split(',').map(t => t.trim()).filter(Boolean);
      await window.cys.p1AddJournal({
        kind: newKind,
        memoryType: newKind === 'memory' ? newMemoryType : null,
        title: newTitle.trim(),
        body: newBody.trim() || undefined,
        tags: tags.length ? tags : undefined,
        isApprovedMemory: newApproved,
        scoutMayMention: newMayMention,
        linkedTaskId: newLinkedTask.trim() || undefined
      });
      setNewTitle('');
      setNewBody('');
      setNewTags('');
      setNewLinkedTask('');
      setNewApproved(newKind === 'memory');
      setNewMayMention(newKind === 'memory');
      await onStateUpdated();
      await fetchEntries(0, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save entry.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (entry: P1JournalEntry) => {
    setEditingId(entry.id);
    setEditTitle(entry.title);
    setEditBody(entry.body || '');
    setEditKind(entry.kind);
    setEditMemoryType(entry.memory_type ?? null);
    setEditTags(parseTags(entry.tags_json).join(', '));
    setEditApproved(entry.is_approved_memory === 1);
    setEditMayMention(entry.scout_may_mention === 1);
  };

  const saveEdit = async () => {
    if (!editingId || !editTitle.trim()) return;
    try {
      const tags = editTags.split(',').map(t => t.trim()).filter(Boolean);
      await window.cys.p1UpdateJournal({
        id: editingId,
        title: editTitle.trim(),
        body: editBody.trim(),
        kind: editKind,
        memoryType: editMemoryType,
        tags,
        isApprovedMemory: editApproved,
        scoutMayMention: editMayMention
      });
      setEditingId(null);
      await onStateUpdated();
      await fetchEntries(0, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update entry.');
    }
  };

  const togglePin = async (id: string, currentPinned: number) => {
    try {
      await window.cys.p1PinJournal(id, currentPinned !== 1);
      await onStateUpdated();
      await fetchEntries(0, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to pin entry.');
    }
  };

  const toggleApproved = async (id: string, currentApproved: number) => {
    try {
      await window.cys.p1ToggleApprovedMemory(id, currentApproved !== 1);
      await onStateUpdated();
      await fetchEntries(0, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to toggle approved memory.');
    }
  };

  const toggleMentionable = async (id: string, currentMentionable: number) => {
    try {
      await window.cys.p1ToggleMentionable(id, currentMentionable !== 1);
      await onStateUpdated();
      await fetchEntries(0, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to toggle mention permission.');
    }
  };

  const deleteEntry = async (id: string) => {
    try {
      await window.cys.p1DeleteJournal(id);
      await onStateUpdated();
      await fetchEntries(0, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete entry.');
    }
  };

  const handleApproveProposal = async (id: string) => {
    try {
      await window.cys.p1ApproveMemoryProposal(id, true);
      await fetchProposals();
      await fetchEntries(0, false);
      await onStateUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to approve memory proposal.');
    }
  };

  const handleRejectProposal = async (id: string) => {
    try {
      await window.cys.p1RejectMemoryProposal(id);
      await fetchProposals();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to reject memory proposal.');
    }
  };

  const startEditProposal = (p: P1JournalEntry) => {
    setEditingProposalId(p.id);
    setProposalEditTitle(p.title);
    setProposalEditBody(p.body || '');
    setProposalEditType((p.memory_type as MemoryType) || 'win');
  };

  const saveEditProposal = async () => {
    if (!editingProposalId || !proposalEditTitle.trim()) return;
    try {
      await window.cys.p1EditAndApproveMemoryProposal(editingProposalId, {
        title: proposalEditTitle.trim(),
        body: proposalEditBody.trim() || undefined,
        memoryType: proposalEditType,
        scoutMayMention: true
      });
      setEditingProposalId(null);
      await fetchProposals();
      await fetchEntries(0, false);
      await onStateUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to edit and approve proposal.');
    }
  };

  const testScoutRecall = async () => {
    try {
      const res = await window.cys.p1GetMemoryRecallPrompt();
      setRecallPreview(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to generate Scout memory recall preview.');
    }
  };

  const clearFilters = () => {
    setSearch('');
    setKindFilter('all');
    setMemoryTypeFilter('all');
    setTagFilter('');
    setOnlyApproved(false);
    setOnlyMentionable(false);
    setFromDate('');
    setToDate('');
    setSortBy('pinned');
  };

  const isFilterActive = search || kindFilter !== 'all' || memoryTypeFilter !== 'all' || tagFilter || onlyApproved || onlyMentionable || fromDate || toDate || sortBy !== 'pinned';

  return (
    <>
      <div className="privacy-banner-card">
        <ShieldCheck size={20} />
        <div>
          <strong>User-Approved Memory & Privacy Guarantee</strong>
          <span>
            Scout strictly refers to memories you have explicitly saved or approved. Ordinary notes, reflections, and app activity
            never silently become profile facts. You can review, edit, or revoke memory permissions at any time.
          </span>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: '14px' }}>{error}</div>}

      {/* Pending Scout Memory Proposals Banner */}
      {proposals.length > 0 && (
        <section className="panel" style={{ marginBottom: '16px', border: '1px solid #ffd477', background: 'rgba(214, 168, 75, 0.06)' }}>
          <div className="panel-heading">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={18} style={{ color: '#ffd477' }} />
              <div>
                <div className="eyebrow" style={{ color: '#ffd477' }}>PENDING SCOUT PROPOSALS ({proposals.length})</div>
                <h3 style={{ margin: 0, fontSize: '15px' }}>Scout suggested these memories for your approval</h3>
              </div>
            </div>
          </div>
          <p style={{ fontSize: '12px', color: '#b9c2e2', margin: '8px 0 14px' }}>
            Scout never saves memories silently. Choose <strong>Approve</strong>, <strong>Edit & Approve</strong>, or <strong>Reject</strong> (unapproved proposals are immediately wiped with zero retention).
          </p>

          <div style={{ display: 'grid', gap: '10px' }}>
            {proposals.map(p => {
              const isEditing = editingProposalId === p.id;
              if (isEditing) {
                return (
                  <div key={p.id} style={{ background: '#11152d', padding: '12px', borderRadius: '8px', border: '1px solid #d6a84b', display: 'grid', gap: '8px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '8px' }}>
                      <select
                        value={proposalEditType}
                        onChange={e => setProposalEditType(e.target.value as MemoryType)}
                        style={{ padding: '8px', borderRadius: '6px', background: '#1c2142', border: '1px solid #303653', color: 'inherit' }}
                      >
                        <option value="win">Win / Progress</option>
                        <option value="goal">Goal</option>
                        <option value="preference">Preference</option>
                        <option value="note">Key Note</option>
                      </select>
                      <input
                        value={proposalEditTitle}
                        onChange={e => setProposalEditTitle(e.target.value)}
                        placeholder="Memory Title"
                        maxLength={120}
                        style={{ padding: '8px', borderRadius: '6px', background: '#1c2142', border: '1px solid #303653', color: 'inherit' }}
                      />
                    </div>
                    <textarea
                      value={proposalEditBody}
                      onChange={e => setProposalEditBody(e.target.value)}
                      placeholder="Context (optional)"
                      rows={2}
                      style={{ padding: '8px', borderRadius: '6px', background: '#1c2142', border: '1px solid #303653', color: 'inherit', resize: 'vertical' }}
                    />
                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                      <button className="button button-light" onClick={() => setEditingProposalId(null)}>Cancel</button>
                      <button className="button button-dark" onClick={() => void saveEditProposal()}>
                        <Check size={14} /> Approve with edits
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#11152d', padding: '12px 14px', borderRadius: '8px', border: '1px solid #303653' }}>
                  <div style={{ display: 'grid', gap: '4px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="category-tag productive">{p.memory_type || 'memory'}</span>
                      <strong style={{ fontSize: '13px' }}>{p.title}</strong>
                      {p.source_event && <small style={{ color: 'var(--muted)', fontSize: '10px' }}>({p.source_event})</small>}
                    </div>
                    {p.body && <span style={{ fontSize: '12px', color: '#b9c2e2' }}>{p.body}</span>}
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                    <button
                      className="button button-dark"
                      style={{ padding: '6px 12px', fontSize: '12px', background: '#1b4b2c', borderColor: '#2e7d43', color: '#88f0a0' }}
                      onClick={() => void handleApproveProposal(p.id)}
                      title="Approve memory for Scout"
                    >
                      <Check size={13} /> Approve
                    </button>
                    <button
                      className="button button-light"
                      style={{ padding: '6px 10px', fontSize: '12px' }}
                      onClick={() => startEditProposal(p)}
                      title="Edit title or context before approving"
                    >
                      <Edit2 size={13} /> Edit
                    </button>
                    <button
                      className="button button-light"
                      style={{ padding: '6px 10px', fontSize: '12px', color: '#ff8a8a', borderColor: '#5c2222' }}
                      onClick={() => void handleRejectProposal(p.id)}
                      title="Reject and delete immediately with zero data retention"
                    >
                      <Trash2 size={13} /> Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Scout Recall Preview Card if tested */}
      {recallPreview && (
        <div style={{ padding: '12px 16px', background: '#161b3d', borderRadius: '8px', border: '1px solid #6366f1', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#818cf8', fontWeight: 600 }}>
              Scout Memory Recall Simulation
            </div>
            {recallPreview.hasRecall ? (
              <div style={{ marginTop: '4px', fontSize: '13px', color: '#fff' }}>
                💭 <em>"{recallPreview.message}"</em>
                <div style={{ fontSize: '10px', color: 'var(--muted)', marginTop: '2px' }}>
                  Referencing memory: <strong>{recallPreview.memory?.title}</strong>
                </div>
              </div>
            ) : (
              <div style={{ marginTop: '4px', fontSize: '12px', color: '#aeb8dc' }}>
                No mentionable memories approved yet. Approve a memory and enable "Scout May Mention" to preview recall.
              </div>
            )}
          </div>
          <button className="button button-light" style={{ padding: '4px 8px', fontSize: '11px' }} onClick={() => setRecallPreview(null)}>
            Dismiss
          </button>
        </div>
      )}

      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">P1.2 · LOCAL MEMORY & JOURNAL</div>
            <h3>Add a moment, note, or approved memory</h3>
          </div>
          <button
            type="button"
            className="button button-light"
            style={{ fontSize: '11px', padding: '6px 10px' }}
            onClick={() => setShowPrompts(!showPrompts)}
          >
            <Sparkles size={13} style={{ color: '#ffd477' }} />
            {showPrompts ? 'Hide inspiration' : 'Need inspiration?'}
          </button>
        </div>

        {/* Authored Journal Sparks Drawer */}
        {showPrompts && (
          <div style={{ marginTop: '10px', padding: '12px', background: '#12152d', borderRadius: '8px', border: '1px solid #303653', display: 'grid', gap: '6px' }}>
            <span style={{ fontSize: '11px', color: '#ffd477', fontWeight: 600 }}>Pick a question to spark reflection:</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {promptsList.map((prompt, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="button button-light"
                  style={{ textAlign: 'left', fontSize: '11px', padding: '6px 10px', height: 'auto', whiteSpace: 'normal' }}
                  onClick={() => {
                    setNewTitle(prompt);
                    setNewKind('reflection');
                    setShowPrompts(false);
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={e => void handleCreate(e)} style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: newKind === 'memory' ? '140px 140px 1fr' : '160px 1fr', gap: '10px' }}>
            <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
              Kind
              <select value={newKind} onChange={e => handleKindSelect(e.target.value as P1JournalKind)} style={{ padding: '10px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}>
                <option value="memory">Memory (for Scout)</option>
                <option value="note">Note (private)</option>
                <option value="reflection">Reflection</option>
                <option value="achievement">Achievement</option>
              </select>
            </label>

            {newKind === 'memory' && (
              <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
                Memory Type
                <select value={newMemoryType} onChange={e => setNewMemoryType(e.target.value as MemoryType)} style={{ padding: '10px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}>
                  <option value="win">Win / Progress</option>
                  <option value="goal">Goal</option>
                  <option value="preference">Preference</option>
                  <option value="note">Key Note</option>
                </select>
              </label>
            )}

            <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
              Title
              <input
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                placeholder="A moment, preference or key note (max 120 chars)"
                maxLength={120}
                required
                style={{ padding: '10px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
              />
            </label>
          </div>

          <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
            Body context (optional, max 4000 chars)
            <textarea
              value={newBody}
              onChange={e => setNewBody(e.target.value)}
              placeholder="Add details, background, or personal reflection..."
              maxLength={4000}
              rows={3}
              style={{ width: '100%', padding: '10px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit', resize: 'vertical' }}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
              Tags (comma-separated, max 10)
              <input
                value={newTags}
                onChange={e => setNewTags(e.target.value)}
                placeholder="e.g. focus, idea, morning-ritual"
                style={{ padding: '10px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
              Link to Task ID (optional)
              <input
                value={newLinkedTask}
                onChange={e => setNewLinkedTask(e.target.value)}
                placeholder="Optional task ID reference"
                style={{ padding: '10px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: '#151936', borderRadius: '8px', border: '1px solid var(--line, #303653)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                <ShieldCheck size={16} style={{ color: newApproved ? '#87c99e' : 'var(--muted)' }} />
                <span>Save as Approved Scout Memory</span>
              </div>
              <button
                type="button"
                className={`switch ${newApproved ? 'on' : ''}`}
                onClick={() => setNewApproved(!newApproved)}
              >
                <i />
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: '#151936', borderRadius: '8px', border: '1px solid var(--line, #303653)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                <Sparkles size={16} style={{ color: newMayMention ? '#ffd477' : 'var(--muted)' }} />
                <span>Scout may mention in conversation</span>
              </div>
              <button
                type="button"
                className={`switch ${newMayMention ? 'on' : ''}`}
                onClick={() => setNewMayMention(!newMayMention)}
                disabled={!newApproved}
              >
                <i />
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
            <button className="button button-dark" type="submit" disabled={saving || !newTitle.trim()}>
              <Plus size={15} /> {saving ? 'Saving…' : 'Save to journal'}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" style={{ marginTop: '16px' }}>
        <div className="panel-heading">
          <div>
            <div className="eyebrow">SEARCH & FILTER (FTS5 ACCELERATED)</div>
            <h3>Explore moments & memories</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="button button-light"
              style={{ padding: '4px 10px', fontSize: '11px' }}
              onClick={() => void testScoutRecall()}
              title="Preview how Scout deterministically recalls an approved memory"
            >
              <Sparkles size={12} style={{ color: '#ffd477' }} /> Test Scout Recall
            </button>
            <span className="p0-count">{totalCount} {totalCount === 1 ? 'entry' : 'entries'}</span>
          </div>
        </div>

        <div className="p1-journal-controls">
          <div className="p1-filter-row">
            <div style={{ position: 'relative', flex: '1', minWidth: '200px' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--muted)' }} />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search moments, tags, context (FTS indexed)..."
                style={{ width: '100%', paddingLeft: '32px' }}
              />
            </div>

            <select value={kindFilter} onChange={e => setKindFilter(e.target.value as typeof kindFilter)}>
              <option value="all">All kinds</option>
              <option value="memory">Memories only</option>
              <option value="note">Notes only</option>
              <option value="reflection">Reflections only</option>
              <option value="achievement">Achievements only</option>
            </select>

            <select value={memoryTypeFilter} onChange={e => setMemoryTypeFilter(e.target.value as typeof memoryTypeFilter)}>
              <option value="all">All memory types</option>
              <option value="win">Wins only</option>
              <option value="goal">Goals only</option>
              <option value="preference">Preferences only</option>
              <option value="note">Notes only</option>
            </select>

            <select value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}>
              <option value="pinned">Pinned first</option>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>

          <div className="p1-filter-row">
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--muted)' }}>
              From:
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} />
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--muted)' }}>
              To:
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} />
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={onlyApproved}
                onChange={e => setOnlyApproved(e.target.checked)}
                style={{ accentColor: 'var(--gold, #d6a84b)' }}
              />
              Approved memories
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={onlyMentionable}
                onChange={e => setOnlyMentionable(e.target.checked)}
                style={{ accentColor: '#87c99e' }}
              />
              Mentionable by Scout
            </label>

            {tagFilter && (
              <span className="p1-tag-chip" onClick={() => setTagFilter('')}>
                Tag: {tagFilter} <X size={12} />
              </span>
            )}

            {isFilterActive && (
              <button className="button button-light" style={{ padding: '6px 10px', fontSize: '11px' }} onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        </div>

        {items.length === 0 ? (
          totalCount === 0 && !isFilterActive ? (
            <div className="empty-state" style={{ padding: '36px', textAlign: 'center' }}>
              <BookHeart size={32} style={{ margin: '0 auto 10px', color: 'var(--accent, #6366f1)' }} />
              <strong>No journal entries yet</strong>
              <p style={{ maxWidth: '480px', margin: '8px auto', fontSize: '12px', color: 'var(--muted)' }}>
                Scout’s journal is a safe, private space on this device. Save a memory, a reflection, or a note to help Scout remember what matters to you.
              </p>
            </div>
          ) : (
            <div className="empty-state" style={{ padding: '36px', textAlign: 'center' }}>
              <Search size={32} style={{ margin: '0 auto 10px', color: 'var(--muted)' }} />
              <strong>No matching journal entries</strong>
              <p style={{ maxWidth: '480px', margin: '8px auto', fontSize: '12px', color: 'var(--muted)' }}>
                No entries match your search query or selected filters. Try adjusting your search term or date range.
              </p>
              <button className="button button-light" style={{ margin: '10px auto 0' }} onClick={clearFilters}>
                Reset all filters
              </button>
            </div>
          )
        ) : (
          <div style={{ marginTop: '16px' }}>
            {items.map(entry => {
              const tags = parseTags(entry.tags_json);
              const isEditing = editingId === entry.id;
              const isExpanded = expandedId === entry.id;

              if (isEditing) {
                return (
                  <div key={entry.id} className="p1-journal-card" style={{ border: '1px solid #d6a84b' }}>
                    <strong style={{ fontSize: '13px' }}>Editing Entry</strong>
                    <div className="p1-edit-form">
                      <div style={{ display: 'grid', gridTemplateColumns: '140px 140px 1fr', gap: '8px' }}>
                        <select value={editKind} onChange={e => setEditKind(e.target.value as P1JournalKind)}>
                          <option value="memory">Memory</option>
                          <option value="note">Note</option>
                          <option value="reflection">Reflection</option>
                          <option value="achievement">Achievement</option>
                        </select>
                        <select value={editMemoryType || 'note'} onChange={e => setEditMemoryType(e.target.value as MemoryType)}>
                          <option value="win">Win / Progress</option>
                          <option value="goal">Goal</option>
                          <option value="preference">Preference</option>
                          <option value="note">Key Note</option>
                        </select>
                        <input
                          value={editTitle}
                          onChange={e => setEditTitle(e.target.value)}
                          maxLength={120}
                          placeholder="Title"
                        />
                      </div>
                      <textarea
                        value={editBody}
                        onChange={e => setEditBody(e.target.value)}
                        maxLength={4000}
                        rows={3}
                        placeholder="Body context"
                      />
                      <input
                        value={editTags}
                        onChange={e => setEditTags(e.target.value)}
                        placeholder="Tags (comma-separated)"
                      />
                      <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={editApproved}
                            onChange={e => setEditApproved(e.target.checked)}
                            style={{ accentColor: 'var(--gold, #d6a84b)' }}
                          />
                          Allow Scout to reference this memory
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={editMayMention}
                            onChange={e => setEditMayMention(e.target.checked)}
                            style={{ accentColor: '#87c99e' }}
                          />
                          Scout may mention in conversation
                        </label>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '6px' }}>
                        <button className="button button-light" onClick={() => setEditingId(null)}>Cancel</button>
                        <button className="button button-dark" onClick={() => void saveEdit()}>Save changes</button>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <article key={entry.id} className={`p1-journal-card ${entry.pinned ? 'pinned' : ''}`}>
                  <div className="p1-journal-header">
                    <div className="p1-journal-badges">
                      <span className="category-tag productive">{entry.kind}</span>

                      {entry.memory_type && (
                        <span className="category-tag unclassified">{entry.memory_type}</span>
                      )}

                      <button
                        type="button"
                        className={`p1-memory-badge ${entry.is_approved_memory ? 'approved' : 'private'}`}
                        onClick={() => void toggleApproved(entry.id, entry.is_approved_memory)}
                        title={entry.is_approved_memory ? 'User-Approved Memory: Click to revoke Scout recall' : 'Private Note: Click to allow Scout recall'}
                        style={{ cursor: 'pointer', border: 'none' }}
                      >
                        {entry.is_approved_memory ? <ShieldCheck size={12} /> : <Lock size={12} />}
                        <span>{entry.is_approved_memory ? 'Approved Scout Memory' : 'Private Note'}</span>
                      </button>

                      {entry.is_approved_memory === 1 && (
                        <button
                          type="button"
                          className={`p1-memory-badge ${entry.scout_may_mention ? 'approved' : 'private'}`}
                          onClick={() => void toggleMentionable(entry.id, entry.scout_may_mention)}
                          title="Click to toggle whether Scout is permitted to mention this in dialogue"
                          style={{ cursor: 'pointer', border: 'none' }}
                        >
                          <Sparkles size={11} style={{ color: entry.scout_may_mention ? '#ffd477' : 'var(--muted)' }} />
                          <span>{entry.scout_may_mention ? 'Mentionable' : 'Mention Muted'}</span>
                        </button>
                      )}

                      {entry.pinned === 1 && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#ffd477', fontSize: '11px' }}>
                          <Pin size={12} /> Pinned
                        </span>
                      )}

                      {entry.linked_task_id && (
                        <span className="p1-linked-badge">
                          <LinkIcon size={10} /> Task #{entry.linked_task_id.slice(0, 8)}
                        </span>
                      )}
                      {entry.linked_milestone_code && (
                        <span className="p1-linked-badge">
                          <Award size={10} /> {entry.linked_milestone_code}
                        </span>
                      )}
                      {entry.linked_ritual_id && (
                        <span className="p1-linked-badge">
                          <Clock3 size={10} /> Ritual #{entry.linked_ritual_id.slice(0, 8)}
                        </span>
                      )}
                    </div>

                    <div className="p1-entry-actions">
                      <button
                        title={entry.pinned ? 'Unpin entry' : 'Pin to top'}
                        onClick={() => void togglePin(entry.id, entry.pinned)}
                        style={{ color: entry.pinned ? '#ffd477' : 'inherit' }}
                      >
                        <Pin size={15} />
                      </button>
                      <button title="Edit entry" onClick={() => startEdit(entry)}>
                        <Edit2 size={15} />
                      </button>
                      <button title="Delete entry" onClick={() => void deleteEntry(entry.id)}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  <h4 style={{ margin: '4px 0 2px', fontSize: '15px' }}>{entry.title}</h4>

                  {entry.body && (
                    <p style={{ margin: '4px 0', fontSize: '13px', color: '#b9c2e2', whiteSpace: 'pre-wrap', lineHeight: '1.5' }}>
                      {entry.body}
                    </p>
                  )}

                  {tags.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '4px 0' }}>
                      {tags.map(tag => (
                        <span key={tag} className="p1-tag-chip" onClick={() => setTagFilter(tag)} title={`Filter by tag #${tag}`}>
                          <Tag size={10} /> #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', fontSize: '11px', color: '#aeb8dc' }}>
                    <span>
                      Created {formatDate(entry.created_at)}
                      {entry.updated_at && entry.updated_at !== entry.created_at && (
                        <small style={{ marginLeft: '6px', color: 'var(--muted)' }}>(edited {formatDate(entry.updated_at)})</small>
                      )}
                    </span>

                    <button
                      type="button"
                      className="button-link"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      style={{ background: 'transparent', border: 'none', color: '#a5b4fc', cursor: 'pointer', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}
                    >
                      {isExpanded ? <>Hide details <ChevronUp size={12} /></> : <>Details <ChevronDown size={12} /></>}
                    </button>
                  </div>

                  {isExpanded && (
                    <div style={{ marginTop: '10px', padding: '10px 12px', background: '#12152b', borderRadius: '8px', border: '1px solid #2d3350', fontSize: '11px', color: '#aeb8dc', display: 'grid', gap: '4px' }}>
                      <div><strong style={{ color: '#fff' }}>Entry ID:</strong> <code style={{ color: '#ffd477' }}>{entry.id}</code></div>
                      <div><strong style={{ color: '#fff' }}>Privacy status:</strong> {entry.is_approved_memory ? 'Approved for Scout recall during companion interactions' : 'Private — hidden from Scout inference'}</div>
                      <div><strong style={{ color: '#fff' }}>Scout Mention permission:</strong> {entry.scout_may_mention ? 'Granted — Scout may bring this up' : 'Muted — Scout will not bring this up'}</div>
                      {entry.memory_type && <div><strong style={{ color: '#fff' }}>Memory Type:</strong> {entry.memory_type}</div>}
                      {entry.proposal_status && <div><strong style={{ color: '#fff' }}>Proposal status:</strong> {entry.proposal_status}</div>}
                      {entry.source_event && <div><strong style={{ color: '#fff' }}>Source event:</strong> {entry.source_event}</div>}
                      {entry.linked_task_id && <div><strong style={{ color: '#fff' }}>Linked Task ID:</strong> {entry.linked_task_id}</div>}
                      {entry.linked_session_id && <div><strong style={{ color: '#fff' }}>Linked Focus Session:</strong> {entry.linked_session_id}</div>}
                      {entry.linked_ritual_id && <div><strong style={{ color: '#fff' }}>Linked Ritual ID:</strong> {entry.linked_ritual_id}</div>}
                      {entry.linked_milestone_code && <div><strong style={{ color: '#fff' }}>Linked Milestone Code:</strong> {entry.linked_milestone_code}</div>}
                      <small style={{ color: 'var(--muted)', marginTop: '4px' }}>
                        Local-first guarantee: Stored in private SQLite DB. Zero telemetry, zero AI prompts, zero remote sync.
                      </small>
                    </div>
                  )}
                </article>
              );
            })}

            {hasMore && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '16px' }}>
                <button
                  type="button"
                  className="button button-light"
                  disabled={loading}
                  onClick={() => void fetchEntries(items.length, true)}
                >
                  {loading ? 'Loading more…' : 'Load more entries'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatDays(daysJson: string): string {
  try {
    const days: number[] = JSON.parse(daysJson);
    if (!days || days.length === 0) return 'Any day';
    if (days.length === 7) return 'Every day';
    if (days.length === 5 && days.every(d => d >= 1 && d <= 5)) return 'Mon–Fri';
    if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends';
    return days.map(d => DAY_LABELS[d] ?? d).join(', ');
  } catch {
    return 'Mon–Fri';
  }
}

function parseSteps(stepsJson: string): string[] {
  try {
    const parsed = JSON.parse(stepsJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function RitualsSection({ state, onStateUpdated }: { state: P1State; onStateUpdated: () => Promise<void> }) {
  const [dueRituals, setDueRituals] = useState<P1Ritual[]>([]);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  // Create / Edit modal state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [ritualType, setRitualType] = useState<P1RitualType>('custom');
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);
  const [steps, setSteps] = useState<string[]>(['Step 1']);
  const [newStepText, setNewStepText] = useState('');
  const [targetAction, setTargetAction] = useState<string>('');
  const [routineId, setRoutineId] = useState<string>('');
  const [routineTemplates, setRoutineTemplates] = useState<Array<{ id: string; name: string; description: string; steps: string[] }>>([]);
  const [enabled, setEnabled] = useState(true);

  const loadDue = async () => {
    try {
      const due = await window.cys.p1GetDueRituals();
      setDueRituals(due);
    } catch {
      // Ignored
    }
  };

  useEffect(() => {
    void loadDue();
    window.cys.p1GetRoutineTemplates().then(setRoutineTemplates).catch(() => {});
  }, [state.rituals]);

  const handleComplete = async (id: string) => {
    try {
      setError('');
      await window.cys.p1CompleteRitual(id, notes[id] || '');
      setNotes(prev => ({ ...prev, [id]: '' }));
      await onStateUpdated();
      await loadDue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not complete ritual.');
    }
  };

  const handleSnooze = async (id: string, minutes = 15) => {
    try {
      setError('');
      await window.cys.p1SnoozeRitual(id, minutes);
      await onStateUpdated();
      await loadDue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not snooze ritual.');
    }
  };

  const handleSkip = async (id: string) => {
    try {
      setError('');
      await window.cys.p1SkipRitual(id);
      await onStateUpdated();
      await loadDue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not skip ritual.');
    }
  };

  const handleToggle = async (id: string, currentEnabled: number) => {
    try {
      setError('');
      await window.cys.p1ToggleRitual(id, currentEnabled !== 1);
      await onStateUpdated();
      await loadDue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not toggle ritual.');
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      setError('');
      await window.cys.p1DuplicateRitual(id);
      await onStateUpdated();
      await loadDue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not duplicate ritual.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      setError('');
      await window.cys.p1DeleteRitual(id);
      await onStateUpdated();
      await loadDue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete ritual.');
    }
  };

  const handleMove = async (id: string, direction: 'up' | 'down') => {
    const list = [...state.rituals];
    const index = list.findIndex(r => r.id === id);
    if (index < 0) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= list.length) return;
    const [moved] = list.splice(index, 1);
    if (moved) list.splice(targetIndex, 0, moved);
    try {
      setError('');
      await window.cys.p1ReorderRituals(list.map(r => r.id));
      await onStateUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reorder rituals.');
    }
  };

  const startCreate = () => {
    setEditingId(null);
    setName('');
    setRitualType('custom');
    setTimeOfDay('09:00');
    setDaysOfWeek([1, 2, 3, 4, 5]);
    setSteps(['Step 1']);
    setNewStepText('');
    setTargetAction('');
    setRoutineId('');
    setEnabled(true);
    setIsEditorOpen(true);
  };

  const startEdit = (r: P1Ritual) => {
    setEditingId(r.id);
    setName(r.name);
    setRitualType(r.ritual_type);
    setTimeOfDay(r.time_of_day || '');
    setDaysOfWeek(JSON.parse(r.days_of_week_json || '[1,2,3,4,5]'));
    setSteps(parseSteps(r.steps_json));
    setNewStepText('');
    setTargetAction(r.target_action || '');
    setRoutineId(r.routine_id || '');
    setEnabled(r.enabled === 1);
    setIsEditorOpen(true);
  };

  const saveEditor = async () => {
    if (!name.trim()) return;
    if (steps.length === 0) return;
    try {
      setError('');
      await window.cys.p1SaveRitual({
        id: editingId || undefined,
        name: name.trim(),
        ritualType,
        timeOfDay: timeOfDay.trim() || undefined,
        daysOfWeek,
        steps,
        targetAction: targetAction || undefined,
        routineId: routineId || undefined,
        enabled
      });
      setIsEditorOpen(false);
      await onStateUpdated();
      await loadDue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save ritual.');
    }
  };

  const toggleDay = (day: number) => {
    setDaysOfWeek(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day].sort()));
  };

  const addStep = () => {
    if (!newStepText.trim()) return;
    if (steps.length >= 10) return;
    setSteps(prev => [...prev, newStepText.trim()]);
    setNewStepText('');
  };

  const removeStep = (idx: number) => {
    setSteps(prev => prev.filter((_, i) => i !== idx));
  };

  return (
    <>
      <div className="privacy-banner-card">
        <ShieldCheck size={20} />
        <div>
          <strong>Daily Rituals & Rhythms — Compassionate Boundaries</strong>
          <span>
            Rituals are gentle rhythms that run while CaughtYouSlacking is open. If your computer was asleep or the app was closed during a scheduled time, rituals simply remain available today — never marked as missed, late, or overdue. Zero streaks, zero guilt.
          </span>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: '14px' }}>{error}</div>}

      {dueRituals.length > 0 && (
        <div className="p1-due-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Clock size={20} style={{ color: '#ffd477' }} />
            <div>
              <strong style={{ display: 'block', color: '#ffd477', fontSize: '13px' }}>
                Ritual Ready: {dueRituals[0]?.name}
                {dueRituals[0]?.is_catchup && (
                  <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '4px', background: '#273561', color: '#ffd477', fontSize: '11px', fontWeight: 600, marginLeft: '8px' }}>
                    ✨ Available today
                  </span>
                )}
              </strong>
              <span style={{ fontSize: '11px', color: '#c5cae5' }}>
                {dueRituals[0]?.is_catchup
                  ? `Scheduled for ${dueRituals[0]?.time_of_day || 'earlier today'}. Ready whenever you want — snooze or skip anytime with zero guilt.`
                  : `Scheduled for ${dueRituals[0]?.time_of_day || 'today'}. Complete it when ready, snooze, or skip with zero guilt.`}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="button button-dark" onClick={() => void handleComplete(dueRituals[0]!.id)}>
              <Check size={14} /> Complete now
            </button>
            <button className="button button-light" onClick={() => void handleSnooze(dueRituals[0]!.id, 15)}>
              Snooze 15m
            </button>
            <button className="button button-light" onClick={() => void handleSkip(dueRituals[0]!.id)}>
              Skip today
            </button>
          </div>
        </div>
      )}

      {isEditorOpen && (
        <section className="panel" style={{ border: '1px solid #d6a84b', marginBottom: '16px' }}>
          <div className="panel-heading">
            <div>
              <div className="eyebrow">{editingId ? 'EDIT RITUAL' : 'NEW CUSTOM RITUAL'}</div>
              <h3>{editingId ? `Editing: ${name}` : 'Create a repeatable check-in'}</h3>
            </div>
            <button className="button button-light" onClick={() => setIsEditorOpen(false)}>
              <X size={14} /> Close
            </button>
          </div>

          <div style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px 140px', gap: '10px' }}>
              <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
                Ritual Name
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. Midday walk & water"
                  maxLength={80}
                  required
                  style={{ padding: '9px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
                />
              </label>

              <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
                Ritual Type
                <select
                  value={ritualType}
                  onChange={e => setRitualType(e.target.value as P1RitualType)}
                  style={{ padding: '9px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
                >
                  <option value="morning">Morning Intention</option>
                  <option value="work">Workday Check-in</option>
                  <option value="break">Break Reset</option>
                  <option value="evening">Evening Reflection</option>
                  <option value="custom">Custom Ritual</option>
                </select>
              </label>

              <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
                Time of Day (HH:mm)
                <input
                  type="time"
                  value={timeOfDay}
                  onChange={e => setTimeOfDay(e.target.value)}
                  style={{ padding: '9px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
                />
              </label>
            </div>

            <div>
              <span style={{ display: 'block', fontSize: '11px', color: 'var(--muted)', marginBottom: '6px' }}>
                Days of Week
              </span>
              <div className="p1-days-row">
                {[1, 2, 3, 4, 5, 6, 0].map(day => (
                  <button
                    key={day}
                    type="button"
                    className={`p1-day-btn ${daysOfWeek.includes(day) ? 'selected' : ''}`}
                    onClick={() => toggleDay(day)}
                  >
                    {DAY_LABELS[day]}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
                Optional Target Action
                <select
                  value={targetAction}
                  onChange={e => setTargetAction(e.target.value)}
                  style={{ padding: '9px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
                >
                  <option value="">None (pure reflection / checklist)</option>
                  <option value="choose_mission">Choose today's main mission</option>
                  <option value="start_focus">Start focus block</option>
                  <option value="break_reset">Take a break</option>
                  <option value="evening_review">Review weekly achievements</option>
                </select>
              </label>

              <label style={{ display: 'grid', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
                Link to Routine Template (optional)
                <select
                  value={routineId}
                  onChange={e => {
                    const selectedId = e.target.value;
                    setRoutineId(selectedId);
                    if (selectedId) {
                      const found = routineTemplates.find(rt => rt.id === selectedId);
                      if (found && found.steps.length > 0) {
                        setSteps(found.steps);
                      }
                    }
                  }}
                  style={{ padding: '9px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit' }}
                >
                  <option value="">None (custom steps)</option>
                  {routineTemplates.map(rt => (
                    <option key={rt.id} value={rt.id}>{rt.name}</option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <span style={{ display: 'block', fontSize: '11px', color: 'var(--muted)', marginBottom: '6px' }}>
                Checklist Steps ({steps.length} of 10)
              </span>
              <div style={{ display: 'grid', gap: '6px' }}>
                {steps.map((st, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#11152d', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--line, #303653)' }}>
                    <span style={{ fontSize: '11px', color: '#ffd477', width: '20px' }}>{i + 1}.</span>
                    <span style={{ flex: 1, fontSize: '12px' }}>{st}</span>
                    <button type="button" className="button-link" onClick={() => removeStep(i)} style={{ color: 'var(--muted)', border: 'none', background: 'transparent', cursor: 'pointer' }}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {steps.length < 10 && (
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                  <input
                    value={newStepText}
                    onChange={e => setNewStepText(e.target.value)}
                    placeholder="Enter next prompt or step (max 200 chars)"
                    maxLength={200}
                    style={{ flex: 1, padding: '8px', borderRadius: '6px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit', fontSize: '12px' }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addStep(); } }}
                  />
                  <button type="button" className="button button-light" onClick={addStep} disabled={!newStepText.trim()}>
                    <Plus size={14} /> Add step
                  </button>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: '#11152d', borderRadius: '8px', border: '1px solid var(--line, #303653)' }}>
              <span style={{ fontSize: '12px' }}>Enable this ritual schedule</span>
              <button
                type="button"
                className={`switch ${enabled ? 'on' : ''}`}
                onClick={() => setEnabled(!enabled)}
              >
                <i />
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
              <button className="button button-light" onClick={() => setIsEditorOpen(false)}>
                Cancel
              </button>
              <button className="button button-dark" onClick={() => void saveEditor()} disabled={!name.trim() || steps.length === 0}>
                {editingId ? 'Save changes' : 'Create ritual'}
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">YOUR ACTIVE RHYTHMS</div>
            <h3>Daily rituals ({state.rituals.length})</h3>
          </div>
          <button className="button button-dark" onClick={startCreate}>
            <Plus size={15} /> Create custom ritual
          </button>
        </div>

        <div style={{ display: 'grid', gap: '12px', marginTop: '14px' }}>
          {state.rituals.map((r, index) => {
            const stepsList = parseSteps(r.steps_json);
            const isDue = dueRituals.some(d => d.id === r.id);

            return (
              <article key={r.id} className={`p1-ritual-card ${!r.enabled ? 'disabled' : ''} ${isDue ? 'due' : ''}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    <span className="category-tag productive">{r.ritual_type}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--muted)' }}>
                      <Clock size={12} /> {r.time_of_day || 'Flexible'} · {formatDays(r.days_of_week_json)}
                    </span>
                    {r.target_action && (
                      <span className="p1-linked-badge">
                        Action: {r.target_action.replace(/_/g, ' ')}
                      </span>
                    )}
                    {r.routine_id && (
                      <span className="p1-linked-badge" style={{ borderColor: '#6366f1', color: '#a5b4fc' }}>
                        Routine: {routineTemplates.find(rt => rt.id === r.routine_id)?.name || 'Linked'}
                      </span>
                    )}
                    {isDue && (
                      <span style={{ fontSize: '10px', color: '#ffd477', background: '#273561', padding: '2px 6px', borderRadius: '4px', fontWeight: 600 }}>
                        ✨ Available today
                      </span>
                    )}
                    {r.snoozed_until && new Date(r.snoozed_until) > new Date() && (
                      <span style={{ color: '#ffd477', fontSize: '10px' }}>
                        💤 Snoozed
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      className={`switch ${r.enabled ? 'on' : ''}`}
                      onClick={() => void handleToggle(r.id, r.enabled)}
                      title={r.enabled ? 'Disable ritual' : 'Enable ritual'}
                    >
                      <i />
                    </button>
                    <div className="p1-entry-actions">
                      <button title="Move up" aria-label={`Move ritual "${r.name}" up`} disabled={index === 0} onClick={() => void handleMove(r.id, 'up')}>
                        <ArrowUp size={13} />
                      </button>
                      <button title="Move down" aria-label={`Move ritual "${r.name}" down`} disabled={index === state.rituals.length - 1} onClick={() => void handleMove(r.id, 'down')}>
                        <ArrowDown size={13} />
                      </button>
                      <button title="Duplicate ritual" aria-label={`Duplicate ritual "${r.name}"`} onClick={() => void handleDuplicate(r.id)}>
                        <Copy size={13} />
                      </button>
                      <button title="Edit ritual" aria-label={`Edit ritual "${r.name}"`} onClick={() => startEdit(r)}>
                        <Edit2 size={13} />
                      </button>
                      <button title="Delete ritual" aria-label={`Delete ritual "${r.name}"`} onClick={() => void handleDelete(r.id)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 style={{ margin: '4px 0 2px', fontSize: '15px', color: r.enabled ? 'inherit' : 'var(--muted)' }}>
                    {r.name}
                  </h3>
                  <small style={{ color: 'var(--muted)', fontSize: '11px' }}>
                    {r.last_completed_at ? `Last completed ${formatDate(r.last_completed_at)}` : 'Not completed yet today'}
                  </small>
                </div>

                <div className="p1-ritual-steps">
                  {stepsList.map((step, idx) => {
                    const stepKey = `${r.id}-${idx}`;
                    const isChecked = Boolean(checkedSteps[stepKey]);
                    return (
                      <div
                        key={idx}
                        className={`p1-ritual-step-item ${isChecked ? 'checked' : ''}`}
                        onClick={() => setCheckedSteps(prev => ({ ...prev, [stepKey]: !prev[stepKey] }))}
                      >
                        {isChecked ? (
                          <CheckSquare size={14} style={{ color: '#87c99e' }} />
                        ) : (
                          <Square size={14} style={{ color: 'var(--muted)' }} />
                        )}
                        <span>{step}</span>
                      </div>
                    );
                  })}
                </div>

                {r.enabled === 1 && (
                  <div style={{ display: 'grid', gap: '8px', marginTop: '4px' }}>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        value={notes[r.id] ?? ''}
                        onChange={e => setNotes(prev => ({ ...prev, [r.id]: e.target.value }))}
                        placeholder="Reflection or takeaway (optional)"
                        maxLength={500}
                        style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', background: '#11152d', border: '1px solid var(--line, #303653)', color: 'inherit', fontSize: '12px' }}
                      />
                      <button
                        className="button button-dark"
                        onClick={() => void handleComplete(r.id)}
                      >
                        <Check size={14} /> Complete
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="button button-light"
                        style={{ padding: '4px 8px', fontSize: '11px' }}
                        onClick={() => void handleSnooze(r.id, 15)}
                      >
                        <Clock size={11} /> Snooze 15m
                      </button>
                      <button
                        type="button"
                        className="button button-light"
                        style={{ padding: '4px 8px', fontSize: '11px' }}
                        onClick={() => void handleSkip(r.id)}
                      >
                        Skip today (no penalty)
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="panel" style={{ marginTop: '16px' }}>
        <div className="panel-heading" style={{ cursor: 'pointer' }} onClick={() => setShowHistory(!showHistory)}>
          <div>
            <div className="eyebrow">CONTINUITY & HISTORY</div>
            <h3>Recent ritual completions ({state.completions?.length ?? 0})</h3>
          </div>
          <button className="button-link" style={{ background: 'transparent', border: 'none', color: '#a5b4fc', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
            {showHistory ? <>Hide history <ChevronUp size={14} /></> : <>View history <ChevronDown size={14} /></>}
          </button>
        </div>

        {showHistory && (
          <div style={{ marginTop: '12px' }}>
            {state.completions?.length ? (
              <div className="routine-history-list">
                {state.completions.map(c => (
                  <div key={c.id} className="p0-task-row">
                    <div className="p0-task-main">
                      <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Check size={13} style={{ color: '#87c99e' }} /> {c.ritual_name || 'Ritual'}
                      </strong>
                      {c.note && <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>"{c.note}"</span>}
                      <small style={{ color: 'var(--muted)' }}>
                        Completed {formatDate(c.completed_at)} {c.occurrence_date ? `· Occurrence: ${c.occurrence_date}` : ''}
                      </small>
                    </div>
                    <span className="category-tag productive">{c.ritual_type || 'ritual'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state" style={{ padding: '24px', textAlign: 'center' }}>
                <CalendarCheck size={24} style={{ margin: '0 auto 8px', color: 'var(--accent, #6366f1)' }} />
                <strong>No completions recorded yet</strong>
                <p style={{ maxWidth: '480px', margin: '6px auto', fontSize: '12px', color: 'var(--muted)' }}>
                  Complete a daily ritual above to start recording completions in your weekly review.
                </p>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}

function BasecampSection({ state, onStateUpdated }: { state: P1State; onStateUpdated: () => Promise<void> }) {
  const [basecampTab, setBasecampTab] = useState<'canvas' | 'path' | 'collection'>('canvas');
  const [filterCategory, setFilterCategory] = useState<'all' | BasecampItemCategory>('all');
  const [showHistory, setShowHistory] = useState(false);
  const [showLocked, setShowLocked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [imageFailed, setImageFailed] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const basecamp = state.basecamp;
  const items = basecamp?.items || [];
  const layout = basecamp?.layout || [];
  const adventurePath = basecamp?.adventurePath || [];
  const unlocks = state.unlocks || [];

  const handleEquip = async (category: 'environment' | 'accessory' | 'decoration', code: string | null) => {
    setBusy(true);
    setMessage('');
    try {
      await window.cys.p1Equip(category, code);
      await onStateUpdated();
      setMessage(code ? 'Scout equipped!' : 'Item unequipped.');
      setTimeout(() => setMessage(''), 3000);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not equip item.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetDefaults = async () => {
    setBusy(true);
    setMessage('');
    try {
      await window.cys.p1ResetBasecamp();
      await onStateUpdated();
      setMessage('Default equipment restored.');
      setTimeout(() => setMessage(''), 3000);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not restore defaults.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateItemPosition = async (itemId: string, x: number, y: number, z = 0, hidden = false) => {
    try {
      await window.cys.p1UpdateBasecampItemPosition(itemId, x, y, z, hidden);
      await onStateUpdated();
    } catch (e) {
      console.warn('Could not update item position:', e);
    }
  };

  const handleToggleHideItem = async (layoutItem: BasecampLayoutItem) => {
    try {
      await window.cys.p1UpdateBasecampItemPosition(layoutItem.itemId, layoutItem.x, layoutItem.y, layoutItem.z, !layoutItem.hidden);
      await onStateUpdated();
      setMessage(!layoutItem.hidden ? 'Item stowed from campsite.' : 'Item placed on campsite.');
      setTimeout(() => setMessage(''), 3000);
    } catch (e) {
      console.warn('Could not toggle item visibility:', e);
    }
  };

  const handleResetLayout = async () => {
    setBusy(true);
    setMessage('');
    try {
      await window.cys.p1ResetBasecampLayout();
      await onStateUpdated();
      setMessage('Campsite layout reset to default.');
      setTimeout(() => setMessage(''), 3000);
    } catch (e) {
      setMessage('Could not reset campsite layout.');
    } finally {
      setBusy(false);
    }
  };

  const currentEnv = items.find(i => i.category === 'environment' && i.isEquipped) || items.find(i => i.code === 'cozy-desk');
  const currentAcc = items.find(i => i.category === 'accessory' && i.isEquipped);
  const currentDec = items.find(i => i.category === 'decoration' && i.isEquipped);

  const selectedItemDef = items.find(i => i.code === selectedItemId);
  const selectedLayout = layout.find(l => l.itemId === selectedItemId);

  const filteredItems = items.filter(i => {
    if (filterCategory !== 'all' && i.category !== filterCategory) return false;
    if (!showLocked && !i.isUnlocked) return false;
    return true;
  });

  return (
    <>
      {message && <div className="success-banner" style={{ marginBottom: '14px' }}>{message}</div>}

      {/* Active Basecamp Hero Viewport */}
      <section className="p1-basecamp-hero">
        <div className="p1-basecamp-scout">
          {!imageFailed ? (
            <img
              src="./assets/scout-hero.jpg"
              alt="Scout at Basecamp"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <ScoutFallbackAvatar state="happy" size={80} />
          )}
        </div>

        <div className="p1-basecamp-hero-copy">
          <div className="eyebrow" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <MapPin size={13} style={{ color: '#ffd477' }} />
            CURRENT BASECAMP · {currentEnv?.locationName?.toUpperCase() || 'BASECAMP OUTPOST'}
          </div>
          <h2>{currentEnv?.title || 'Cozy Desk Outpost'}</h2>
          <p>{currentEnv?.description || 'A quiet, grounded home for your daily focus sessions.'}</p>

          <div className="p1-basecamp-chips">
            <span className="p1-basecamp-chip" title="Active Environment">
              <span>{currentEnv?.icon || '🏕️'}</span> {currentEnv?.title || 'Cozy Desk'}
            </span>

            {currentAcc ? (
              <span className="p1-basecamp-chip" title="Equipped Accessory">
                <span>{currentAcc.icon}</span> {currentAcc.title}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleEquip('accessory', null)}
                  title="Unequip accessory"
                >
                  ×
                </button>
              </span>
            ) : (
              <span className="p1-basecamp-chip" style={{ opacity: 0.6 }}>
                <span>🧣</span> No accessory equipped
              </span>
            )}

            {currentDec ? (
              <span className="p1-basecamp-chip" title="Equipped Decoration">
                <span>{currentDec.icon}</span> {currentDec.title}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleEquip('decoration', null)}
                  title="Unequip decoration"
                >
                  ×
                </button>
              </span>
            ) : (
              <span className="p1-basecamp-chip" style={{ opacity: 0.6 }}>
                <span>🪴</span> No decoration equipped
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="button button-light"
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            disabled={busy}
            onClick={() => void handleResetDefaults()}
            title="Restore Cozy Desk, Golden Scarf & Potted Succulent defaults"
          >
            <RotateCcw size={14} /> Restore defaults
          </button>
        </div>
      </section>

      {/* Navigation Sub-Tabs: Campsite Canvas vs Adventure Path vs Catalog */}
      <div className="p1-filter-row" style={{ margin: '16px 0 14px' }}>
        <button
          type="button"
          className={`p1-day-btn ${basecampTab === 'canvas' ? 'selected' : ''}`}
          onClick={() => setBasecampTab('canvas')}
        >
          🏕️ Campsite View & Layout
        </button>
        <button
          type="button"
          className={`p1-day-btn ${basecampTab === 'path' ? 'selected' : ''}`}
          onClick={() => setBasecampTab('path')}
        >
          🗺️ Adventure Path Map ({adventurePath.filter(c => c.isReached).length} of {adventurePath.length})
        </button>
        <button
          type="button"
          className={`p1-day-btn ${basecampTab === 'collection' ? 'selected' : ''}`}
          onClick={() => setBasecampTab('collection')}
        >
          🎒 Rewards Collection ({basecamp?.unlockedCount ?? 0} Unlocked)
        </button>
      </div>

      {/* TAB 1: 2D Campsite Scene & Decoration Canvas */}
      {basecampTab === 'canvas' && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">P1.5 · BASECAMP CAMPSITE DECORATOR</div>
              <h3>Scout's campsite arrangement</h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--muted)' }}>
                Decorate Scout's camp with earned items. Click any placed item to move, nudge, or stow it.
              </p>
            </div>
            <button
              type="button"
              className="button button-light"
              disabled={busy}
              onClick={() => void handleResetLayout()}
              title="Reset all item placements to default positions"
            >
              <RotateCcw size={13} /> Reset Layout
            </button>
          </div>

          {/* 2D Campsite Canvas */}
          <div
            className="campsite-canvas"
            style={{
              position: 'relative',
              width: '100%',
              height: '320px',
              borderRadius: '12px',
              border: '1px solid #30375a',
              background: 'linear-gradient(180deg, #0e1227 0%, #151b3a 60%, #1a2347 100%)',
              overflow: 'hidden',
              marginTop: '12px',
              userSelect: 'none'
            }}
          >
            {/* Ambient Background Scenery Indicator */}
            <div style={{ position: 'absolute', top: 12, left: 16, fontSize: '11px', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {currentEnv?.title || 'Cozy Desk Outpost'}
            </div>

            {/* Scout Character in Camp Center */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                zIndex: 4,
                textAlign: 'center',
                pointerEvents: 'none'
              }}
            >
              <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'rgba(214, 168, 75, 0.2)', border: '2px solid var(--gold, #d6a84b)', display: 'grid', placeItems: 'center', margin: '0 auto', fontSize: '28px' }}>
                🐕
              </div>
              <span style={{ fontSize: '10px', color: '#ffd477', fontWeight: 600, marginTop: '2px', display: 'block' }}>
                Scout
              </span>
            </div>

            {/* Placed Items on Canvas */}
            {layout
              .filter(l => !l.hidden)
              .map(l => {
                const itemDef = items.find(i => i.code === l.itemId);
                if (!itemDef) return null;
                const isSelected = selectedItemId === l.itemId;

                return (
                  <div
                    key={l.itemId}
                    onClick={() => setSelectedItemId(l.itemId)}
                    title={`${itemDef.title} (${itemDef.category}) · Click to adjust position`}
                    style={{
                      position: 'absolute',
                      left: `${l.x}%`,
                      top: `${l.y}%`,
                      transform: 'translate(-50%, -50%)',
                      zIndex: l.z,
                      cursor: 'pointer',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      background: isSelected ? 'rgba(214, 168, 75, 0.3)' : 'rgba(20, 25, 50, 0.75)',
                      border: isSelected ? '2px solid var(--gold, #d6a84b)' : '1px solid rgba(255,255,255,0.15)',
                      boxShadow: isSelected ? '0 0 14px rgba(214, 168, 75, 0.5)' : '0 2px 8px rgba(0,0,0,0.4)',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center'
                    }}
                  >
                    <span style={{ fontSize: '24px' }}>{itemDef.icon}</span>
                    <span style={{ fontSize: '9px', color: isSelected ? '#ffd477' : '#c5cee8', marginTop: '2px', fontWeight: isSelected ? 700 : 400 }}>
                      {itemDef.title}
                    </span>
                  </div>
                );
              })}
          </div>

          {/* Selected Item Positioning Controls */}
          {selectedItemDef && selectedLayout && (
            <div style={{ marginTop: '14px', padding: '14px 16px', background: '#121630', borderRadius: '10px', border: '1px solid var(--gold, #d6a84b)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '20px' }}>{selectedItemDef.icon}</span>
                  <div>
                    <strong style={{ fontSize: '13px', color: '#fff' }}>{selectedItemDef.title}</strong>
                    <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'block' }}>
                      Layer: {selectedItemDef.layer || 'surface'} · Position: ({Math.round(selectedLayout.x)}%, {Math.round(selectedLayout.y)}%)
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '4px 10px' }}
                    onClick={() => void handleToggleHideItem(selectedLayout)}
                  >
                    {selectedLayout.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                    {selectedLayout.hidden ? 'Show on camp' : 'Hide / Stow'}
                  </button>
                  <button
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '4px 8px' }}
                    onClick={() => setSelectedItemId(null)}
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>

              {/* Position Nudge Buttons & Sliders */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '12px', alignItems: 'center' }}>
                <label style={{ fontSize: '11px', color: 'var(--muted)' }}>
                  Horizontal Position (X: {Math.round(selectedLayout.x)}%)
                  <input
                    type="range"
                    min="5"
                    max="95"
                    value={selectedLayout.x}
                    onChange={e => void handleUpdateItemPosition(selectedLayout.itemId, Number(e.target.value), selectedLayout.y, selectedLayout.z, selectedLayout.hidden)}
                    style={{ width: '100%', marginTop: '4px', accentColor: '#d6a84b' }}
                  />
                </label>

                <label style={{ fontSize: '11px', color: 'var(--muted)' }}>
                  Vertical Position (Y: {Math.round(selectedLayout.y)}%)
                  <input
                    type="range"
                    min="10"
                    max="90"
                    value={selectedLayout.y}
                    onChange={e => void handleUpdateItemPosition(selectedLayout.itemId, selectedLayout.x, Number(e.target.value), selectedLayout.z, selectedLayout.hidden)}
                    style={{ width: '100%', marginTop: '4px', accentColor: '#d6a84b' }}
                  />
                </label>

                <div style={{ display: 'flex', gap: '4px', alignSelf: 'end' }}>
                  <button
                    type="button"
                    className="button button-light"
                    style={{ padding: '6px 8px', fontSize: '11px' }}
                    onClick={() => void handleUpdateItemPosition(selectedLayout.itemId, selectedLayout.x - 5, selectedLayout.y, selectedLayout.z, selectedLayout.hidden)}
                    title="Nudge Left"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className="button button-light"
                    style={{ padding: '6px 8px', fontSize: '11px' }}
                    onClick={() => void handleUpdateItemPosition(selectedLayout.itemId, selectedLayout.x + 5, selectedLayout.y, selectedLayout.z, selectedLayout.hidden)}
                    title="Nudge Right"
                  >
                    →
                  </button>
                  <button
                    type="button"
                    className="button button-light"
                    style={{ padding: '6px 8px', fontSize: '11px' }}
                    onClick={() => void handleUpdateItemPosition(selectedLayout.itemId, selectedLayout.x, selectedLayout.y - 5, selectedLayout.z, selectedLayout.hidden)}
                    title="Nudge Up"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="button button-light"
                    style={{ padding: '6px 8px', fontSize: '11px' }}
                    onClick={() => void handleUpdateItemPosition(selectedLayout.itemId, selectedLayout.x, selectedLayout.y + 5, selectedLayout.z, selectedLayout.hidden)}
                    title="Nudge Down"
                  >
                    ↓
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Placeable Items Inventory Palette */}
          <div style={{ marginTop: '16px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--gold, #d6a84b)', display: 'block', marginBottom: '8px' }}>
              Unlocked campsite items ({layout.length} placeable)
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
              {layout.map(l => {
                const itemDef = items.find(i => i.code === l.itemId);
                if (!itemDef) return null;
                const isSelected = selectedItemId === l.itemId;

                return (
                  <button
                    key={l.itemId}
                    type="button"
                    onClick={() => setSelectedItemId(l.itemId)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: isSelected ? 'rgba(214, 168, 75, 0.15)' : 'rgba(255,255,255,0.03)',
                      border: isSelected ? '1px solid var(--gold, #d6a84b)' : '1px solid rgba(255,255,255,0.08)',
                      color: 'inherit',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <span style={{ fontSize: '18px' }}>{itemDef.icon}</span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ fontSize: '11px', display: 'block', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                        {itemDef.title}
                      </strong>
                      <small style={{ fontSize: '9px', color: l.hidden ? '#ff8a8a' : '#87c99e' }}>
                        {l.hidden ? 'Hidden / Stowed' : 'Active on camp'}
                      </small>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: Adventure Path (Camps & Landmarks Map) */}
      {basecampTab === 'path' && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">P1.5 · EXPEDITION MAP</div>
              <h3>The Scout Adventure Path</h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--muted)' }}>
                Milestone camps and scenic landmarks unlocked sequentially as your relationship with Scout deepens.
              </p>
            </div>
          </div>

          <div style={{ display: 'grid', gap: '14px', marginTop: '14px' }}>
            {adventurePath.map((camp, index) => {
              const isCurrentEnv = currentEnv?.code === camp.id;
              return (
                <article
                  key={camp.id}
                  style={{
                    padding: '16px 18px',
                    borderRadius: '12px',
                    background: camp.isReached ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.25)',
                    border: camp.isCurrent ? '2px solid var(--gold, #d6a84b)' : camp.isReached ? '1px solid rgba(255,255,255,0.1)' : '1px dashed rgba(255,255,255,0.08)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '16px',
                    opacity: camp.isReached ? 1 : 0.6
                  }}
                >
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: camp.isReached ? 'rgba(214, 168, 75, 0.15)' : 'rgba(255,255,255,0.05)', display: 'grid', placeItems: 'center', fontSize: '24px', flexShrink: 0 }}>
                      {camp.icon}
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className={`category-tag ${camp.isReached ? 'productive' : 'neutral'}`}>
                          Level {camp.level} Landmark
                        </span>
                        {camp.isCurrent && (
                          <span className="p1-memory-badge approved">
                            <Check size={11} /> Current Camp
                          </span>
                        )}
                        <strong style={{ fontSize: '14px', color: camp.isReached ? '#fff' : '#aaa' }}>
                          {camp.name}
                        </strong>
                      </div>

                      <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '4px 0 6px', lineHeight: 1.4 }}>
                        {camp.description}
                      </p>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '11px', color: 'var(--muted)' }}>
                        <span>Required threshold: <b>{camp.minPoints} points</b></span>
                        <span>·</span>
                        <span>Discoveries: {camp.unlockedItems.join(', ')}</span>
                      </div>
                    </div>
                  </div>

                  <div style={{ flexShrink: 0 }}>
                    {camp.isReached ? (
                      isCurrentEnv ? (
                        <span style={{ fontSize: '12px', color: 'var(--gold, #d6a84b)', fontWeight: 600 }}>
                          Active Outpost
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="button button-dark"
                          disabled={busy}
                          onClick={() => void handleEquip('environment', camp.id)}
                          style={{ fontSize: '11px', padding: '6px 12px' }}
                        >
                          Visit Landmark
                        </button>
                      )
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#ffd477' }}>
                        <Lock size={13} />
                        <span>Reaches at {camp.minPoints} pts</span>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 3: Rewards Collection & Catalog */}
      {basecampTab === 'collection' && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">COLLECTION & EXPEDITIONS</div>
              <h3>Basecamp catalog ({basecamp?.unlockedCount ?? 0} of {basecamp?.totalCount ?? 0} unlocked)</h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--muted)' }}>
                Earned strictly by showing up. Never bought, no loot boxes, and unlocked items are permanently yours.
              </p>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: 'var(--muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showLocked}
                onChange={e => setShowLocked(e.target.checked)}
                style={{ accentColor: '#d6a84b' }}
              />
              Show locked previews
            </label>
          </div>

          <div className="p1-filter-row" style={{ marginTop: '12px' }}>
            {(['all', 'environment', 'accessory', 'decoration', 'memento'] as const).map(cat => (
              <button
                key={cat}
                type="button"
                className={`p1-day-btn ${filterCategory === cat ? 'selected' : ''}`}
                style={{ textTransform: 'capitalize' }}
                onClick={() => setFilterCategory(cat)}
              >
                {cat === 'all' ? `All (${items.length})` : cat === 'environment' ? `Locations (${items.filter(i=>i.category==='environment').length})` : `${cat}s (${items.filter(i=>i.category===cat).length})`}
              </button>
            ))}
          </div>

          <div className="p1-basecamp-grid">
            {filteredItems.map(item => (
              <article
                key={item.code}
                className={`p1-basecamp-card ${item.isEquipped ? 'equipped' : ''} ${!item.isUnlocked ? 'locked' : ''}`}
              >
                <div>
                  <div className="p1-basecamp-card-head">
                    <span className="p1-basecamp-card-icon">{item.icon}</span>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <span className={`category-tag ${item.isUnlocked ? 'productive' : 'neutral'}`}>
                        {item.category}
                      </span>
                      {item.isEquipped && (
                        <span className="p1-memory-badge approved">
                          <Check size={11} /> Equipped
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p1-basecamp-card-title" style={{ marginTop: '10px' }}>
                    <h3>{item.title}</h3>
                    <small>
                      <MapPin size={11} /> {item.locationName}
                    </small>
                  </div>

                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '8px 0 10px', lineHeight: 1.5 }}>
                    {item.description}
                  </p>
                </div>

                <div>
                  {!item.isUnlocked ? (
                    <div className="p1-lock-preview">
                      <Lock size={14} style={{ color: '#ffd477', flexShrink: 0 }} />
                      <span>
                        <b>Unlock condition:</b> {item.unlockCondition}
                      </span>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '10px', color: 'var(--muted)' }}>
                        {item.unlockedAt ? `Earned ${new Date(item.unlockedAt).toLocaleDateString()}` : 'Starter item'}
                      </span>

                      {item.category !== 'memento' && (
                        item.isEquipped ? (
                          item.category !== 'environment' ? (
                            <button
                              type="button"
                              className="button button-light"
                              style={{ padding: '5px 10px', fontSize: '11px' }}
                              disabled={busy}
                              onClick={() => void handleEquip(item.category as 'accessory' | 'decoration', null)}
                            >
                              Unequip
                            </button>
                          ) : (
                            <span style={{ fontSize: '11px', color: 'var(--gold, #d6a84b)', fontWeight: 600 }}>Active</span>
                          )
                        ) : (
                          <button
                            type="button"
                            className="button button-dark"
                            style={{ padding: '5px 12px', fontSize: '11px' }}
                            disabled={busy}
                            onClick={() => void handleEquip(item.category as 'environment' | 'accessory' | 'decoration', item.code)}
                          >
                            {item.category === 'environment' ? 'Visit location' : 'Equip'}
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Progression History */}
      <section className="panel" style={{ marginTop: '16px' }}>
        <div className="panel-heading" style={{ cursor: 'pointer' }} onClick={() => setShowHistory(!showHistory)}>
          <div>
            <div className="eyebrow">CONTINUITY & RECORD</div>
            <h3>Progression history ({unlocks.length} rewards earned)</h3>
          </div>
          <button className="button-link" style={{ background: 'transparent', border: 'none', color: '#a5b4fc', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
            {showHistory ? <>Hide history <ChevronUp size={14} /></> : <>View history <ChevronDown size={14} /></>}
          </button>
        </div>

        {showHistory && (
          <div style={{ marginTop: '14px' }}>
            {unlocks.length > 0 ? (
              <div className="routine-history-list">
                {unlocks.map(u => (
                  <div key={u.code} className="p0-task-row">
                    <div className="p0-task-main">
                      <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Trophy size={14} style={{ color: 'var(--gold, #d6a84b)' }} /> {u.title}
                      </strong>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {u.earned_reason || u.description}
                      </span>
                      <small style={{ color: 'var(--muted)' }}>
                        Unlocked {formatDate(u.unlocked_at)}
                      </small>
                    </div>
                    <span className="category-tag productive">{u.category}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state" style={{ padding: '24px', textAlign: 'center' }}>
                <Trophy size={24} style={{ margin: '0 auto 8px', color: 'var(--gold, #d6a84b)' }} />
                <strong>No progression records found</strong>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Non-Coercive Design Guarantee */}
      <div className="p1-note" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', fontSize: '11px', color: 'var(--muted)', marginTop: '16px' }}>
        <ShieldCheck size={16} style={{ color: 'var(--gold, #d6a84b)', flexShrink: 0 }} />
        <span>
          <b>Safe progression guarantee:</b> All Basecamp rewards are purely cosmetic and supportive. No productivity features are ever locked. Zero loot boxes, zero pay-to-win, zero streak pressure, and zero penalties for missed days.
        </span>
      </div>
    </>
  );
}

function WeeklyReviewSection({ onStateUpdated }: { onStateUpdated: () => Promise<void> }) {
  const [data, setData] = useState<{ metrics: WeeklyReviewMetrics; suggestedUnfinishedTasks: UnfinishedTaskSuggestion[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Toggles & Settings
  const [includeMoodEnergy, setIncludeMoodEnergy] = useState(false);
  const [includeHighlights, setIncludeHighlights] = useState(true);
  const [showComparison, setShowComparison] = useState(true);
  const [weekStart, setWeekStart] = useState<'trailing' | 'monday' | 'sunday'>('trailing');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Guided Steps State
  const [currentStep, setCurrentStep] = useState<'step1_wins' | 'step2_obstacles' | 'step3_change' | 'step4_goals' | 'step5_missions' | 'all'>('step1_wins');

  // Step 1: Wins & Celebrations
  const [wins, setWins] = useState<string[]>([]);
  const [customWinInput, setCustomWinInput] = useState('');
  const [proposeMemoryEnabled, setProposeMemoryEnabled] = useState(false);
  const [proposeMemoryTitle, setProposeMemoryTitle] = useState('');
  const [proposeMemoryBody, setProposeMemoryBody] = useState('');

  // Step 2: What Got In The Way (Obstacles)
  const [obstacles, setObstacles] = useState<string[]>([]);
  const [customObstacleInput, setCustomObstacleInput] = useState('');

  // Step 3: One Focused Change
  const [oneChange, setOneChange] = useState('');

  // Step 4: Weekly Goals (up to 3)
  const [priorities, setPriorities] = useState<Array<{ title: string; targetDate?: string }>>([]);
  const [priorityInput, setPriorityInput] = useState('');
  const [carriedTasks, setCarriedTasks] = useState<Record<string, { selected: boolean; newDueDate: string; addToDailyPlan: boolean }>>({});

  // Step 5: Daily Missions Pre-Allocation & Finalization
  const [missionInput, setMissionInput] = useState('');
  const [missionDateInput, setMissionDateInput] = useState('');
  const [allocatedMissions, setAllocatedMissions] = useState<Array<{ title: string; targetDate: string }>>([]);
  const [reflectionNotes, setReflectionNotes] = useState('');
  const [createJournalEntry, setCreateJournalEntry] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);

  // Saved reviews history state
  const [savedReviews, setSavedReviews] = useState<WeeklyReviewRecord[]>([]);
  const [expandedReviewId, setExpandedReviewId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [editPriorities, setEditPriorities] = useState<string[]>([]);

  const loadReviewData = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await window.cys.p1GetWeeklyReviewData({
        includeMoodEnergy,
        includeHighlights,
        weekStart
      });
      setData(res);
      // Initialize carried tasks dictionary
      const initialCarried: Record<string, { selected: boolean; newDueDate: string; addToDailyPlan: boolean }> = {};
      for (const t of res.suggestedUnfinishedTasks) {
        initialCarried[t.id] = {
          selected: false,
          newDueDate: t.dueAt ? t.dueAt.slice(0, 10) : '',
          addToDailyPlan: false
        };
      }
      setCarriedTasks(initialCarried);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load weekly review metrics.');
    } finally {
      setLoading(false);
    }
  };

  const loadSavedReviews = async () => {
    try {
      const list = await window.cys.p1ListWeeklyReviews();
      setSavedReviews(list);
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    void loadReviewData();
    void loadSavedReviews();
  }, [includeMoodEnergy, includeHighlights, weekStart]);

  const handleWeekStartChange = async (newStart: 'trailing' | 'monday' | 'sunday') => {
    setWeekStart(newStart);
    try {
      await window.cys.p1SavePreference('week_start', newStart);
    } catch {
      // Non-fatal
    }
  };

  // Step 1: Wins management
  const addWin = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (wins.includes(trimmed)) return;
    if (wins.length >= 10) {
      setError('You can record up to 10 key wins.');
      return;
    }
    setWins(prev => [...prev, trimmed]);
    if (!proposeMemoryTitle) {
      setProposeMemoryTitle(trimmed);
    }
    setCustomWinInput('');
  };

  const removeWin = (index: number) => {
    setWins(prev => prev.filter((_, i) => i !== index));
  };

  // Step 2: Obstacles management
  const toggleObstacle = (item: string) => {
    setObstacles(prev => prev.includes(item) ? prev.filter(o => o !== item) : [...prev, item]);
  };

  const addCustomObstacle = () => {
    const trimmed = customObstacleInput.trim();
    if (!trimmed) return;
    if (obstacles.includes(trimmed)) return;
    setObstacles(prev => [...prev, trimmed]);
    setCustomObstacleInput('');
  };

  const removeObstacle = (index: number) => {
    setObstacles(prev => prev.filter((_, i) => i !== index));
  };

  // Step 4: Goals management (up to 3)
  const addGoal = () => {
    const trimmed = priorityInput.trim();
    if (!trimmed) return;
    if (priorities.length >= 3) {
      setError('P1.6 recommends focusing on up to 3 primary weekly goals.');
      return;
    }
    setPriorities(prev => [...prev, { title: trimmed }]);
    setPriorityInput('');
  };

  const removeGoal = (index: number) => {
    setPriorities(prev => prev.filter((_, i) => i !== index));
  };

  const toggleTaskSelection = (taskId: string) => {
    setCarriedTasks(prev => ({
      ...prev,
      [taskId]: {
        selected: !prev[taskId]?.selected,
        newDueDate: prev[taskId]?.newDueDate ?? '',
        addToDailyPlan: prev[taskId]?.addToDailyPlan ?? false
      }
    }));
  };

  const updateTaskDueDate = (taskId: string, newDueDate: string) => {
    setCarriedTasks(prev => ({
      ...prev,
      [taskId]: {
        selected: prev[taskId]?.selected ?? true,
        newDueDate,
        addToDailyPlan: prev[taskId]?.addToDailyPlan ?? false
      }
    }));
  };

  const toggleTaskAddToDailyPlan = (taskId: string) => {
    setCarriedTasks(prev => ({
      ...prev,
      [taskId]: {
        selected: prev[taskId]?.selected ?? true,
        newDueDate: prev[taskId]?.newDueDate ?? '',
        addToDailyPlan: !prev[taskId]?.addToDailyPlan
      }
    }));
  };

  // Step 5: Mission pre-allocation
  const addAllocatedMission = () => {
    const trimmed = missionInput.trim();
    const date = missionDateInput || data?.metrics.toDate;
    if (!trimmed || !date) return;
    setAllocatedMissions(prev => [...prev, { title: trimmed, targetDate: date }]);
    setMissionInput('');
  };

  const removeAllocatedMission = (index: number) => {
    setAllocatedMissions(prev => prev.filter((_, i) => i !== index));
  };

  // Save the full review and next-week plan
  const handleSaveReviewAndPlan = async () => {
    if (!data) return;
    setSavingPlan(true);
    setError('');
    setSuccess('');

    try {
      const selectedCarried = Object.entries(carriedTasks)
        .filter(([, v]) => v.selected)
        .map(([taskId, v]) => ({
          taskId,
          newDueDate: v.newDueDate.trim() || null,
          addToDailyPlanDate: v.addToDailyPlan ? (v.newDueDate.trim() || data.metrics.toDate) : null
        }));

      // Combine direct goals + pre-allocated missions
      const allPriorityMissions = [
        ...priorities.map(p => ({ title: p.title, targetDate: p.targetDate || null })),
        ...allocatedMissions.map(m => ({ title: m.title, targetDate: m.targetDate }))
      ];

      await window.cys.p1SaveWeeklyReview({
        toDate: data.metrics.toDate,
        timeZone: data.metrics.timeZone,
        reflectionNotes: reflectionNotes.trim() || undefined,
        wins: wins.length > 0 ? wins : undefined,
        obstacles: obstacles.length > 0 ? obstacles : undefined,
        oneChange: oneChange.trim() || undefined,
        priorities: priorities.map(p => p.title),
        priorityMissions: allPriorityMissions,
        carriedTasks: selectedCarried,
        includeMoodEnergy,
        includeHighlights,
        createJournalEntry,
        proposeMemory: proposeMemoryEnabled && proposeMemoryTitle.trim() ? {
          title: proposeMemoryTitle.trim(),
          body: proposeMemoryBody.trim() || undefined,
          memoryType: 'win',
          sourceEvent: 'weekly_review'
        } : undefined
      });

      setSuccess('Weekly review and next-week plan saved! Next week missions pre-allocated & Basecamp updated.');
      setReflectionNotes('');
      setPriorities([]);
      setAllocatedMissions([]);
      setWins([]);
      setObstacles([]);
      setOneChange('');
      setProposeMemoryEnabled(false);
      setProposeMemoryTitle('');
      setProposeMemoryBody('');
      setCurrentStep('step1_wins');
      await loadSavedReviews();
      await onStateUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save weekly review.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleExportMarkdown = async (id: string) => {
    try {
      const md = await window.cys.p1ExportWeeklyReviewMarkdown(id);
      await navigator.clipboard.writeText(md);
      setCopiedId(id);
      setSuccess('Weekly review exported to Markdown and copied to clipboard! 📋');
      setTimeout(() => setCopiedId(null), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to export Markdown.');
    }
  };

  const handleDownloadMarkdown = async (id: string, fromDate: string, toDate: string) => {
    try {
      const md = await window.cys.p1ExportWeeklyReviewMarkdown(id);
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `scout-weekly-review-${fromDate}-to-${toDate}.md`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setSuccess('Markdown exported and file downloaded! 💾');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to download Markdown.');
    }
  };

  const handleDeleteReview = async (id: string) => {
    if (!confirm('Are you sure you want to delete this weekly review entry?')) return;
    try {
      await window.cys.p1DeleteWeeklyReview(id);
      await loadSavedReviews();
      if (expandedReviewId === id) setExpandedReviewId(null);
      if (editingId === id) setEditingId(null);
      setSuccess('Weekly review deleted.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete review.');
    }
  };

  const startEdit = (review: WeeklyReviewRecord) => {
    setEditingId(review.id);
    setEditNotes(review.reflectionNotes);
    setEditPriorities([...review.priorities]);
  };

  const handleUpdateReview = async (id: string) => {
    try {
      await window.cys.p1UpdateWeeklyReview({
        id,
        reflectionNotes: editNotes.trim(),
        priorities: editPriorities
      });
      setEditingId(null);
      await loadSavedReviews();
      setSuccess('Weekly review updated.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update review.');
    }
  };

  if (loading && !data) {
    return <div className="panel" style={{ textAlign: 'center', padding: '32px' }}>Computing weekly review metrics…</div>;
  }

  const m = data?.metrics;
  const suggested = data?.suggestedUnfinishedTasks ?? [];

  // Common obstacle chips for quick selection
  const OBSTACLE_PRESETS = [
    'Energy dip or fatigue',
    'Context switching & scattered focus',
    'Ambiguous or unclear next step',
    'Unexpected interruption / urgent ping',
    'Overcommitted scope or too many tasks',
    'Tooling or technical friction',
    'Rest or sleep deficit'
  ];

  // Common high-impact rhythm changes
  const CHANGE_PRESETS = [
    'Schedule dedicated morning focus block',
    'Take a real 10-minute break away from screens',
    'Pick tomorrow’s single top mission tonight',
    'Set a clear stopping boundary at end of workday',
    'Break large tasks into 15-minute sub-steps'
  ];

  return (
    <>
      {error && <div className="error-banner" style={{ marginBottom: '14px' }}>{error}</div>}
      {success && (
        <div className="p1-due-banner" style={{ marginBottom: '14px', background: 'rgba(135,201,158,0.15)', borderColor: '#87c99e' }}>
          <CheckCircle2 size={16} style={{ color: '#87c99e' }} />
          <span style={{ color: '#c9ebd3', fontSize: '13px' }}>{success}</span>
        </div>
      )}

      {/* Hero with local week range */}
      <section className="p1-weekly-hero">
        <div className="p1-weekly-hero-header">
          <div>
            <div className="eyebrow">P1.6 · 5-MINUTE WEEKLY REVIEW & NEXT-WEEK PLAN</div>
            <h2 style={{ margin: '4px 0 6px', fontSize: '22px', color: '#fce4a6' }}>
              Progress without judgment.
            </h2>
            <p style={{ margin: 0, fontSize: '12px', color: '#b8c0df', maxWidth: '640px', lineHeight: 1.5 }}>
              Covers your seven local calendar days: <b>{m?.fromDate}</b> to <b>{m?.toDate}</b>.
              Zero moral scoring, zero streak pressure, and rest days are respected without guilt.
            </p>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '10px' }}>
              <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Week range:</span>
              <button
                type="button"
                className={`category-tag ${weekStart === 'trailing' ? 'productive' : 'neutral'}`}
                style={{ cursor: 'pointer', border: 'none', padding: '3px 8px', fontSize: '11px' }}
                onClick={() => void handleWeekStartChange('trailing')}
              >
                Trailing 7d
              </button>
              <button
                type="button"
                className={`category-tag ${weekStart === 'monday' ? 'productive' : 'neutral'}`}
                style={{ cursor: 'pointer', border: 'none', padding: '3px 8px', fontSize: '11px' }}
                onClick={() => void handleWeekStartChange('monday')}
              >
                Mon – Sun
              </button>
              <button
                type="button"
                className={`category-tag ${weekStart === 'sunday' ? 'productive' : 'neutral'}`}
                style={{ cursor: 'pointer', border: 'none', padding: '3px 8px', fontSize: '11px' }}
                onClick={() => void handleWeekStartChange('sunday')}
              >
                Sun – Sat
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <span className="p1-linked-badge" style={{ padding: '6px 12px', fontSize: '11px' }}>
              <Clock size={13} /> {m?.timeZone}
            </span>
            <button
              type="button"
              className="button button-dark"
              style={{ fontSize: '11px', padding: '6px 12px' }}
              onClick={() => void loadReviewData()}
              disabled={loading}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
        </div>

        {/* 5 Core Metric Cards */}
        {m && (
          <div className="p1-weekly-stats-grid">
            <div className="p1-stat-card">
              <span>Daily missions</span>
              <strong>{m.completedMissions} / {m.plannedMissions}</strong>
              <small>
                {m.plannedMissions === 0
                  ? 'No daily missions scheduled this week.'
                  : `${Math.round((m.completedMissions / Math.max(1, m.plannedMissions)) * 100)}% completed · ${m.carriedForwardMissions} carried forward.`}
              </small>
            </div>

            <div className="p1-stat-card">
              <span>Focus sessions</span>
              <strong>{m.completedSessions} completed</strong>
              <small>
                {m.totalSessions} started · {m.pausedSessions} paused · {m.endedEarlySessions} ended early.
                Accumulated focus: <b>{Math.round(m.accumulatedFocusSeconds / 60)}m</b> (planned {Math.round(m.plannedFocusSeconds / 60)}m).
              </small>
            </div>

            <div className="p1-stat-card">
              <span>Tasks & projects</span>
              <strong>{m.tasksCompleted} finished</strong>
              <small>
                {m.tasksCreated} new tasks created · {m.projectProgress.length} projects active.
              </small>
            </div>

            <div className="p1-stat-card">
              <span>Rest & gentle returns</span>
              <strong>{m.completedBreaks} breaks</strong>
              <small>
                {Math.round(m.accumulatedBreakSeconds / 60)}m break time · {m.successfulReturns} gentle returns without frustration.
              </small>
            </div>

            <div className="p1-stat-card">
              <span>Daily rituals</span>
              <strong>{m.ritualsCompleted} completed</strong>
              <small>
                {m.ritualsSkipped} skipped. Rituals are supportive grounding anchors, never mandatory streaks.
              </small>
            </div>
          </div>
        )}
      </section>

      {/* Comparison with Previous Week */}
      {m?.comparison && (
        <section className="panel" style={{ marginTop: '16px' }}>
          <div className="panel-heading" style={{ cursor: 'pointer' }} onClick={() => setShowComparison(!showComparison)}>
            <div>
              <div className="eyebrow">PREVIOUS WEEK COMPARISON</div>
              <h3>Compared with prior 7 days ({m.comparison.prevFromDate} – {m.comparison.prevToDate})</h3>
            </div>
            <button className="button-link" style={{ background: 'transparent', border: 'none', color: '#a5b4fc', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
              {showComparison ? <>Hide comparison <ChevronUp size={14} /></> : <>Show comparison <ChevronDown size={14} /></>}
            </button>
          </div>

          {showComparison && (
            <div style={{ marginTop: '12px' }}>
              {!m.hasAdequatePreviousData ? (
                <div className="p1-note" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', borderRadius: '8px', background: 'rgba(214,168,75,0.08)', border: '1px solid rgba(214,168,75,0.25)', fontSize: '12px', color: '#ffd477' }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span>{m.previousWeekWarning}</span>
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '10px' }}>
                  <span className={`p1-delta-pill ${m.comparison.focusSecondsDelta >= 0 ? 'positive' : 'neutral'}`}>
                    Focus time: {m.comparison.focusSecondsDelta >= 0 ? '+' : ''}{Math.round(m.comparison.focusSecondsDelta / 60)}m
                  </span>
                  <span className={`p1-delta-pill ${m.comparison.completedSessionsDelta >= 0 ? 'positive' : 'neutral'}`}>
                    Focus blocks: {m.comparison.completedSessionsDelta >= 0 ? '+' : ''}{m.comparison.completedSessionsDelta}
                  </span>
                  <span className={`p1-delta-pill ${m.comparison.completedMissionsDelta >= 0 ? 'positive' : 'neutral'}`}>
                    Completed missions: {m.comparison.completedMissionsDelta >= 0 ? '+' : ''}{m.comparison.completedMissionsDelta}
                  </span>
                  <span className={`p1-delta-pill ${m.comparison.ritualsDelta >= 0 ? 'positive' : 'neutral'}`}>
                    Rituals: {m.comparison.ritualsDelta >= 0 ? '+' : ''}{m.comparison.ritualsDelta}
                  </span>
                </div>
              )}
              <p className="small-muted" style={{ marginTop: '8px' }}>
                Comparisons reflect changes in your recorded rhythm. Showing up at all is what counts.
              </p>
            </div>
          )}
        </section>
      )}

      {/* Optional Data Inclusion Controls */}
      <section className="panel" style={{ marginTop: '16px' }}>
        <div className="eyebrow">OPTIONAL DATA INCLUSION</div>
        <h3>Review scope & privacy controls</h3>
        <p>You choose what data is included in your weekly review. Mood and energy are strictly excluded unless you explicitly turn them on.</p>

        <div className="p1-toggle-row" style={{ marginTop: '12px' }}>
          <span>Include user-authored journal & session reflection notes</span>
          <button className={`switch ${includeHighlights ? 'on' : ''}`} onClick={() => setIncludeHighlights(!includeHighlights)}>
            <i />
          </button>
        </div>

        <div className="p1-toggle-row" style={{ marginTop: '10px' }}>
          <span>Include voluntary mood & energy check-ins</span>
          <button className={`switch ${includeMoodEnergy ? 'on' : ''}`} onClick={() => setIncludeMoodEnergy(!includeMoodEnergy)}>
            <i />
          </button>
        </div>

        {/* User-Authored Highlights Content */}
        {includeHighlights && m && (
          <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <h4 style={{ fontSize: '13px', margin: '0 0 8px', color: '#fce4a6' }}>Authored notes & reflections from this week</h4>
            {m.journalHighlights.length > 0 || m.reflections.length > 0 ? (
              <div style={{ display: 'grid', gap: '8px' }}>
                {m.journalHighlights.map(j => (
                  <div key={j.id} style={{ padding: '8px 12px', background: '#12152b', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)', fontSize: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{j.title}</strong>
                      <span className="category-tag neutral">{j.kind}</span>
                    </div>
                    <span style={{ color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>{j.bodySnippet}</span>
                  </div>
                ))}
                {m.reflections.map(r => (
                  <div key={r.id} style={{ padding: '8px 12px', background: '#12152b', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)', fontSize: '12px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>"{r.note}"</span>
                    <small style={{ display: 'block', color: 'var(--muted)', marginTop: '2px' }}>Outcome: {r.outcome}</small>
                  </div>
                ))}
              </div>
            ) : (
              <p className="small-muted">No journal notes or reflections recorded during these 7 days.</p>
            )}
          </div>
        )}

        {/* Explicit Mood/Energy Trends Content */}
        {includeMoodEnergy && m && (
          <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <h4 style={{ fontSize: '13px', margin: '0 0 8px', color: '#fce4a6' }}>Voluntary mood & energy trends</h4>
            <div className="p1-note" style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '6px', background: 'rgba(255,255,255,0.03)', fontSize: '11px', color: 'var(--muted)', marginBottom: '10px' }}>
              <ShieldCheck size={14} style={{ color: 'var(--gold, #d6a84b)' }} />
              <span>Sourced strictly from your explicit check-ins. No sentiment analysis, mood inference, or background profiling.</span>
            </div>

            {m.moodCheckinsCount > 0 ? (
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                  {Object.entries(m.moodDistribution).map(([mood, count]) => (
                    <span key={mood} className="p1-basecamp-chip" style={{ fontSize: '11px' }}>
                      {mood}: <b>{count}</b>
                    </span>
                  ))}
                  {m.averageEnergy !== null && (
                    <span className="p1-linked-badge">Avg Energy: {m.averageEnergy} / 5</span>
                  )}
                  {m.averageMotivation !== null && (
                    <span className="p1-linked-badge">Avg Motivation: {m.averageMotivation} / 5</span>
                  )}
                </div>

                {m.checkinNotes.length > 0 && (
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {m.checkinNotes.map((cn, i) => (
                      <div key={i} style={{ padding: '6px 10px', background: '#12152b', borderRadius: '6px', fontSize: '11px', color: '#c5cee8' }}>
                        "{cn.note}" <small style={{ color: 'var(--muted)' }}>({cn.mood})</small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="small-muted">No voluntary mood check-ins recorded this week.</p>
            )}
          </div>
        )}
      </section>

      {/* Guided 5-Step Reflection & Next-Week Plan Section */}
      <section className="panel" style={{ marginTop: '16px' }}>
        <div className="panel-heading">
          <div>
            <div className="eyebrow">GUIDED 5-MINUTE FLOW</div>
            <h2>Reflect on this week & plan your next horizon</h2>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--muted)' }}>
              A calming, 5-step reflection. Every step is optional and skippable.
            </p>
          </div>
        </div>

        {/* Step Navigation Pill Bar */}
        <div className="p1-filter-row" style={{ marginTop: '14px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button
            type="button"
            className={`p1-day-btn ${currentStep === 'step1_wins' ? 'selected' : ''}`}
            onClick={() => setCurrentStep('step1_wins')}
          >
            1. Wins ({wins.length})
          </button>
          <button
            type="button"
            className={`p1-day-btn ${currentStep === 'step2_obstacles' ? 'selected' : ''}`}
            onClick={() => setCurrentStep('step2_obstacles')}
          >
            2. Obstacles ({obstacles.length})
          </button>
          <button
            type="button"
            className={`p1-day-btn ${currentStep === 'step3_change' ? 'selected' : ''}`}
            onClick={() => setCurrentStep('step3_change')}
          >
            3. One Change {oneChange ? '✓' : ''}
          </button>
          <button
            type="button"
            className={`p1-day-btn ${currentStep === 'step4_goals' ? 'selected' : ''}`}
            onClick={() => setCurrentStep('step4_goals')}
          >
            4. Goals ({priorities.length}/3)
          </button>
          <button
            type="button"
            className={`p1-day-btn ${currentStep === 'step5_missions' ? 'selected' : ''}`}
            onClick={() => setCurrentStep('step5_missions')}
          >
            5. Daily Missions & Save
          </button>
          <button
            type="button"
            className={`p1-day-btn ${currentStep === 'all' ? 'selected' : ''}`}
            onClick={() => setCurrentStep('all')}
            style={{ marginLeft: 'auto' }}
          >
            View All Steps
          </button>
        </div>

        {/* STEP 1: WINS & CELEBRATIONS */}
        {(currentStep === 'step1_wins' || currentStep === 'all') && (
          <div style={{ marginTop: '20px', padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Trophy size={16} style={{ color: 'var(--gold, #d6a84b)' }} />
              <h3 style={{ margin: 0, fontSize: '15px', color: '#fce4a6' }}>Step 1: Wins & Celebrations</h3>
            </div>
            <p style={{ margin: '4px 0 12px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Acknowledge what went well, big or small. Pick from this week's logged milestones or write your own.
            </p>

            {/* Quick-pick achievements from this week */}
            {m && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
                {m.tasksCompleted > 0 && (
                  <button
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '4px 8px' }}
                    onClick={() => addWin(`Completed ${m.tasksCompleted} tasks and kept moving forward`)}
                  >
                    + {m.tasksCompleted} tasks finished
                  </button>
                )}
                {m.completedSessions > 0 && (
                  <button
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '4px 8px' }}
                    onClick={() => addWin(`Logged ${m.completedSessions} focus sessions (${Math.round(m.accumulatedFocusSeconds / 60)}m)`)}
                  >
                    + {m.completedSessions} focus blocks ({Math.round(m.accumulatedFocusSeconds / 60)}m)
                  </button>
                )}
                {m.ritualsCompleted > 0 && (
                  <button
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '4px 8px' }}
                    onClick={() => addWin(`Grounding anchor: ${m.ritualsCompleted} rituals completed`)}
                  >
                    + {m.ritualsCompleted} rituals completed
                  </button>
                )}
                {m.completedBreaks > 0 && (
                  <button
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '4px 8px' }}
                    onClick={() => addWin(`Prioritized rest with ${m.completedBreaks} refreshing breaks`)}
                  >
                    + {m.completedBreaks} breaks taken
                  </button>
                )}
                {m.completedTaskList.slice(0, 3).map(t => (
                  <button
                    key={t.id}
                    type="button"
                    className="button button-light"
                    style={{ fontSize: '11px', padding: '4px 8px' }}
                    onClick={() => addWin(`Finished task: ${t.title}`)}
                  >
                    + {t.title}
                  </button>
                ))}
              </div>
            )}

            {/* Custom Win Input */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                value={customWinInput}
                onChange={e => setCustomWinInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addWin(customWinInput); } }}
                placeholder="e.g. Finally cleared the backlog, protected lunch break, stayed patient"
                style={{ flex: 1, padding: '8px 12px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '8px', color: 'inherit', fontSize: '12px' }}
              />
              <button
                type="button"
                className="button button-dark"
                onClick={() => addWin(customWinInput)}
                disabled={!customWinInput.trim()}
                style={{ padding: '0 14px', fontSize: '12px' }}
              >
                <Plus size={14} /> Add Win
              </button>
            </div>

            {/* Active Wins List */}
            {wins.length > 0 && (
              <div className="p1-priority-chip-row" style={{ marginTop: '10px' }}>
                {wins.map((w, idx) => (
                  <span key={idx} className="p1-priority-chip" style={{ background: 'rgba(214, 168, 75, 0.12)', borderColor: 'rgba(214, 168, 75, 0.3)' }}>
                    <Sparkles size={12} style={{ color: 'var(--gold, #d6a84b)' }} />
                    <span>{w}</span>
                    <button type="button" onClick={() => removeWin(idx)} title="Remove win">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Optional Memory Proposal (P1.2 Approval Integration) */}
            <div style={{ marginTop: '14px', padding: '10px 12px', background: 'rgba(0,0,0,0.2)', borderRadius: '8px', border: '1px dashed rgba(255,255,255,0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#fce4a6', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={proposeMemoryEnabled}
                  onChange={e => setProposeMemoryEnabled(e.target.checked)}
                  style={{ accentColor: '#d6a84b' }}
                />
                <span>✨ Propose a key win to Scout’s Memory</span>
              </label>
              {proposeMemoryEnabled && (
                <div style={{ marginTop: '8px', display: 'grid', gap: '8px' }}>
                  <input
                    type="text"
                    value={proposeMemoryTitle}
                    onChange={e => setProposeMemoryTitle(e.target.value)}
                    placeholder="Memory title (e.g. Great progress on refactoring)"
                    style={{ padding: '6px 10px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '6px', color: 'inherit', fontSize: '11px' }}
                  />
                  <input
                    type="text"
                    value={proposeMemoryBody}
                    onChange={e => setProposeMemoryBody(e.target.value)}
                    placeholder="Optional context note for Scout"
                    style={{ padding: '6px 10px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '6px', color: 'inherit', fontSize: '11px' }}
                  />
                  <small style={{ color: 'var(--muted)', fontSize: '10px' }}>
                    Memory will be saved as "proposed". You can approve, edit, or reject it in the Journal tab anytime before Scout may mention it.
                  </small>
                </div>
              )}
            </div>

            {/* Step 1 Navigation */}
            {currentStep === 'step1_wins' && (
              <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step2_obstacles')}>
                  <SkipForward size={13} /> Skip
                </button>
                <button type="button" className="button button-dark" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step2_obstacles')}>
                  Next: What Got In The Way <ArrowRight size={13} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: WHAT GOT IN THE WAY (OBSTACLES) */}
        {(currentStep === 'step2_obstacles' || currentStep === 'all') && (
          <div style={{ marginTop: '20px', padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertCircle size={16} style={{ color: '#ffd477' }} />
              <h3 style={{ margin: 0, fontSize: '15px', color: '#fce4a6' }}>Step 2: What Got In The Way</h3>
            </div>
            <p style={{ margin: '4px 0 12px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Gentle awareness of friction. Zero guilt, zero moral scoring. Naming obstacles makes them easier to navigate.
            </p>

            {/* Clickable obstacle presets */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
              {OBSTACLE_PRESETS.map((obs, idx) => {
                const isSelected = obstacles.includes(obs);
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`p1-day-btn ${isSelected ? 'selected' : ''}`}
                    style={{ fontSize: '11px', padding: '4px 10px' }}
                    onClick={() => toggleObstacle(obs)}
                  >
                    {isSelected ? '✓ ' : '+ '} {obs}
                  </button>
                );
              })}
            </div>

            {/* Custom Obstacle Input */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                value={customObstacleInput}
                onChange={e => setCustomObstacleInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCustomObstacle(); } }}
                placeholder="Or describe a specific friction point..."
                style={{ flex: 1, padding: '8px 12px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '8px', color: 'inherit', fontSize: '12px' }}
              />
              <button
                type="button"
                className="button button-dark"
                onClick={addCustomObstacle}
                disabled={!customObstacleInput.trim()}
                style={{ padding: '0 14px', fontSize: '12px' }}
              >
                <Plus size={14} /> Add
              </button>
            </div>

            {/* Active Obstacles List */}
            {obstacles.length > 0 && (
              <div className="p1-priority-chip-row" style={{ marginTop: '10px' }}>
                {obstacles.map((obs, idx) => (
                  <span key={idx} className="p1-priority-chip" style={{ background: 'rgba(255, 138, 138, 0.1)', borderColor: 'rgba(255, 138, 138, 0.25)', color: '#ffb3b3' }}>
                    <AlertTriangle size={12} style={{ color: '#ff8a8a' }} />
                    <span>{obs}</span>
                    <button type="button" onClick={() => removeObstacle(idx)} title="Remove obstacle">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Step 2 Navigation */}
            {currentStep === 'step2_obstacles' && (
              <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step1_wins')}>
                  <ArrowLeft size={13} /> Back
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step3_change')}>
                    <SkipForward size={13} /> Skip
                  </button>
                  <button type="button" className="button button-dark" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step3_change')}>
                    Next: One Change <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: ONE FOCUSED CHANGE FOR NEXT WEEK */}
        {(currentStep === 'step3_change' || currentStep === 'all') && (
          <div style={{ marginTop: '20px', padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Target size={16} style={{ color: 'var(--gold, #d6a84b)' }} />
              <h3 style={{ margin: 0, fontSize: '15px', color: '#fce4a6' }}>Step 3: One Focused Change for Next Week</h3>
            </div>
            <p style={{ margin: '4px 0 12px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Pick just ONE realistic shift in your rhythm for next week. Small adjustments beat overhauls.
            </p>

            {/* Inspiration presets */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
              {CHANGE_PRESETS.map((change, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="button button-light"
                  style={{ fontSize: '11px', padding: '4px 8px' }}
                  onClick={() => setOneChange(change)}
                >
                  {change}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={oneChange}
              onChange={e => setOneChange(e.target.value)}
              placeholder="What is one small shift that would make next week feel more spacious or focused?"
              maxLength={500}
              style={{ width: '100%', padding: '10px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '8px', color: 'inherit', fontSize: '12px' }}
            />

            {/* Step 3 Navigation */}
            {currentStep === 'step3_change' && (
              <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step2_obstacles')}>
                  <ArrowLeft size={13} /> Back
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step4_goals')}>
                    <SkipForward size={13} /> Skip
                  </button>
                  <button type="button" className="button button-dark" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step4_goals')}>
                    Next: Weekly Goals <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 4: CHOOSE UP TO 3 WEEKLY GOALS & COMMITMENTS */}
        {(currentStep === 'step4_goals' || currentStep === 'all') && (
          <div style={{ marginTop: '20px', padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CalendarCheck size={16} style={{ color: 'var(--gold, #d6a84b)' }} />
                <h3 style={{ margin: 0, fontSize: '15px', color: '#fce4a6' }}>Step 4: Choose Up to 3 Weekly Goals</h3>
              </div>
              <span className="category-tag neutral">{priorities.length} / 3 goals chosen</span>
            </div>
            <p style={{ margin: '4px 0 12px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Focus your upcoming week around 1 to 3 primary priorities rather than an endless backlog.
            </p>

            {/* Goal input */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                value={priorityInput}
                onChange={e => setPriorityInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addGoal(); } }}
                placeholder={priorities.length >= 3 ? "Goal limit reached (3 of 3)" : "e.g. Finish client proposal, audit accessibility tokens"}
                disabled={priorities.length >= 3}
                style={{ flex: 1, padding: '8px 12px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '8px', color: 'inherit', fontSize: '12px' }}
              />
              <button
                type="button"
                className="button button-dark"
                onClick={addGoal}
                disabled={!priorityInput.trim() || priorities.length >= 3}
                style={{ padding: '0 14px', fontSize: '12px' }}
              >
                <Plus size={14} /> Add Goal
              </button>
            </div>

            {/* Active Goals List */}
            {priorities.length > 0 && (
              <div className="p1-priority-chip-row" style={{ marginTop: '10px' }}>
                {priorities.map((p, i) => (
                  <span key={i} className="p1-priority-chip">
                    <Target size={12} style={{ color: 'var(--gold, #d6a84b)' }} />
                    <span><b>Goal {i + 1}:</b> {p.title}</span>
                    <button type="button" onClick={() => removeGoal(i)} title="Remove goal">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Suggested Unfinished Commitments Carry-Forward */}
            <div style={{ marginTop: '18px', paddingTop: '14px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <strong style={{ fontSize: '12px', color: '#fce4a6' }}>
                  Unfinished commitments ({suggested.length})
                </strong>
                <small style={{ color: 'var(--muted)', fontSize: '11px' }}>
                  Optional carry-forward · Nothing moves automatically
                </small>
              </div>

              {suggested.length > 0 ? (
                <div className="p1-suggested-tasks-list">
                  {suggested.map(task => {
                    const isSelected = Boolean(carriedTasks[task.id]?.selected);
                    return (
                      <div key={task.id} className={`p1-suggested-task-card ${isSelected ? 'selected' : ''}`}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flex: 1 }}>
                          <button
                            type="button"
                            onClick={() => toggleTaskSelection(task.id)}
                            style={{ background: 'transparent', border: 'none', color: isSelected ? 'var(--gold, #d6a84b)' : '#6e799f', cursor: 'pointer', padding: 0, marginTop: '2px' }}
                          >
                            {isSelected ? <CheckSquare size={18} /> : <Square size={18} />}
                          </button>
                          <div>
                            <strong style={{ fontSize: '13px', color: isSelected ? '#fce4a6' : 'inherit' }}>
                              {task.title}
                            </strong>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '4px', flexWrap: 'wrap' }}>
                              {task.projectName && <span className="p1-linked-badge">{task.projectName}</span>}
                              {task.priority && <span className="category-tag neutral">{task.priority}</span>}
                              {task.scheduledOnDailyPlan && <span className="category-tag productive">On past plan</span>}
                              {task.dueAt && <small style={{ color: 'var(--muted)' }}>Due: {task.dueAt.slice(0, 10)}</small>}
                            </div>
                          </div>
                        </div>

                        {isSelected && (
                          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <label style={{ fontSize: '11px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              Reschedule to:
                              <input
                                type="date"
                                value={carriedTasks[task.id]?.newDueDate ?? ''}
                                onChange={e => updateTaskDueDate(task.id, e.target.value)}
                                style={{ padding: '4px 8px', background: '#0a0c1a', border: '1px solid #363e63', borderRadius: '6px', color: 'inherit', fontSize: '11px' }}
                              />
                            </label>
                            <label style={{ fontSize: '11px', color: '#c5cee8', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={Boolean(carriedTasks[task.id]?.addToDailyPlan)}
                                onChange={() => toggleTaskAddToDailyPlan(task.id)}
                              />
                              Add to daily plan
                            </label>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="small-muted">No open commitments found from this week.</p>
              )}
            </div>

            {/* Step 4 Navigation */}
            {currentStep === 'step4_goals' && (
              <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step3_change')}>
                  <ArrowLeft size={13} /> Back
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step5_missions')}>
                    <SkipForward size={13} /> Skip
                  </button>
                  <button type="button" className="button button-dark" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step5_missions')}>
                    Next: Pre-pick Missions <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 5: PRE-PICK MISSIONS & FINALIZE */}
        {(currentStep === 'step5_missions' || currentStep === 'all') && (
          <div style={{ marginTop: '20px', padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ListTodo size={16} style={{ color: 'var(--gold, #d6a84b)' }} />
              <h3 style={{ margin: 0, fontSize: '15px', color: '#fce4a6' }}>Step 5: Pre-Pick Primary Missions & Finalize</h3>
            </div>
            <p style={{ margin: '4px 0 12px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Optionally pre-allocate top daily missions for upcoming days. These appear directly in your Daily Plan on those dates.
            </p>

            {/* Mission Pre-allocation Row */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input
                type="text"
                value={missionInput}
                onChange={e => setMissionInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addAllocatedMission(); } }}
                placeholder="Mission title (e.g. Kickoff design sprint)"
                style={{ flex: 1, minWidth: '220px', padding: '8px 12px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '8px', color: 'inherit', fontSize: '12px' }}
              />
              <input
                type="date"
                value={missionDateInput}
                onChange={e => setMissionDateInput(e.target.value)}
                title="Target date to place on Daily Plan"
                style={{ padding: '8px 12px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '8px', color: 'inherit', fontSize: '11px' }}
              />
              <button
                type="button"
                className="button button-dark"
                onClick={addAllocatedMission}
                disabled={!missionInput.trim()}
                style={{ padding: '0 14px', fontSize: '12px' }}
              >
                <Plus size={14} /> Schedule Mission
              </button>
            </div>

            {/* Pre-allocated missions list */}
            {allocatedMissions.length > 0 && (
              <div className="p1-priority-chip-row" style={{ marginTop: '10px' }}>
                {allocatedMissions.map((mItem, idx) => (
                  <span key={idx} className="p1-priority-chip" style={{ background: 'rgba(135,201,158,0.12)', borderColor: 'rgba(135,201,158,0.3)', color: '#c9ebd3' }}>
                    <Calendar size={12} style={{ color: '#87c99e' }} />
                    <span><b>{mItem.targetDate}:</b> {mItem.title}</span>
                    <button type="button" onClick={() => removeAllocatedMission(idx)} title="Remove mission">
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Scout Reflection Prompts */}
            <div style={{ marginTop: '16px' }}>
              <strong style={{ fontSize: '12px', color: '#fce4a6', display: 'block', marginBottom: '6px' }}>
                Scout's reflection prompts
              </strong>
              <div className="p1-prompt-list">
                {m?.reflectionPrompts.map((prompt, idx) => (
                  <div key={idx} className="p1-prompt-item">
                    <Sparkles size={14} style={{ color: 'var(--gold, #d6a84b)', flexShrink: 0 }} />
                    <span>{prompt}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* General Reflection Notes */}
            <div style={{ marginTop: '14px' }}>
              <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                Overall reflection & closing thoughts (optional)
                <textarea
                  rows={3}
                  value={reflectionNotes}
                  onChange={e => setReflectionNotes(e.target.value)}
                  placeholder="Any other observations, feelings, or notes to carry with you..."
                  maxLength={5000}
                  style={{ width: '100%', marginTop: '6px', padding: '10px', background: '#0e1124', border: '1px solid #30375a', borderRadius: '8px', color: 'inherit', fontSize: '12px' }}
                />
              </label>
            </div>

            {/* Journal Entry Toggle */}
            <div className="p1-toggle-row" style={{ marginTop: '12px' }}>
              <span style={{ fontSize: '12px' }}>Save a reflective summary into Scout’s Journal</span>
              <button className={`switch ${createJournalEntry ? 'on' : ''}`} onClick={() => setCreateJournalEntry(!createJournalEntry)}>
                <i />
              </button>
            </div>

            {/* Final Action Buttons */}
            <div style={{ marginTop: '20px', display: 'flex', justifyContent: currentStep === 'all' ? 'flex-end' : 'space-between', alignItems: 'center' }}>
              {currentStep === 'step5_missions' && (
                <button type="button" className="button button-light" style={{ fontSize: '12px' }} onClick={() => setCurrentStep('step4_goals')}>
                  <ArrowLeft size={13} /> Back
                </button>
              )}
              <button
                type="button"
                className="button button-primary"
                onClick={() => void handleSaveReviewAndPlan()}
                disabled={savingPlan}
                style={{ padding: '10px 24px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <Save size={16} />
                {savingPlan ? 'Saving review…' : 'Save weekly review & next-week plan'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Review Continuity & Saved History */}
      <section className="panel" style={{ marginTop: '16px' }}>
        <div className="panel-heading">
          <div>
            <div className="eyebrow">CONTINUITY & HISTORY</div>
            <h3>Saved weekly reviews ({savedReviews.length})</h3>
          </div>
        </div>

        {savedReviews.length > 0 ? (
          <div style={{ display: 'grid', gap: '10px', marginTop: '12px' }}>
            {savedReviews.map(review => {
              const isExpanded = expandedReviewId === review.id;
              const isEditing = editingId === review.id;

              return (
                <div key={review.id} className="p1-journal-card">
                  <div className="p1-journal-header">
                    <div>
                      <strong style={{ fontSize: '14px', color: '#fce4a6' }}>
                        Weekly Review: {review.fromDate} – {review.toDate}
                      </strong>
                      <small style={{ display: 'block', color: 'var(--muted)', marginTop: '2px' }}>
                        Saved {formatDate(review.createdAt)} · Timezone: {review.timeZone}
                      </small>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="button button-dark"
                        style={{ padding: '4px 10px', fontSize: '11px', color: copiedId === review.id ? '#87c99e' : 'inherit' }}
                        onClick={() => void handleExportMarkdown(review.id)}
                        title="Export as Markdown and copy to clipboard"
                      >
                        <Copy size={12} /> {copiedId === review.id ? 'Copied!' : 'Copy MD'}
                      </button>
                      <button
                        type="button"
                        className="button button-dark"
                        style={{ padding: '4px 10px', fontSize: '11px' }}
                        onClick={() => void handleDownloadMarkdown(review.id, review.fromDate, review.toDate)}
                        title="Download Markdown as .md file"
                      >
                        <Download size={12} /> Download .md
                      </button>
                      <button
                        type="button"
                        className="button button-dark"
                        style={{ padding: '4px 10px', fontSize: '11px' }}
                        onClick={() => setExpandedReviewId(isExpanded ? null : review.id)}
                      >
                        {isExpanded ? 'Collapse' : 'Details'}
                      </button>
                      <button
                        type="button"
                        className="button button-dark"
                        style={{ padding: '4px 10px', fontSize: '11px' }}
                        onClick={() => (isEditing ? setEditingId(null) : startEdit(review))}
                      >
                        <Edit2 size={12} /> {isEditing ? 'Cancel' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        className="button button-dark"
                        style={{ padding: '4px 10px', fontSize: '11px', color: '#ff8a8a' }}
                        onClick={() => void handleDeleteReview(review.id)}
                        title="Delete this weekly review"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {/* Summary preview */}
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '11px', color: '#b9c2e0' }}>
                    <span><b>{review.summary.completedSessions}</b> sessions</span>
                    <span>•</span>
                    <span><b>{Math.round(review.summary.accumulatedFocusSeconds / 60)}m</b> focus</span>
                    <span>•</span>
                    <span><b>{review.summary.completedMissions}</b> missions</span>
                    <span>•</span>
                    <span><b>{review.summary.ritualsCompleted}</b> rituals</span>
                  </div>

                  {/* Wins and Obstacles preview */}
                  {review.wins && review.wins.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
                      {review.wins.map((w, idx) => (
                        <span key={idx} className="category-tag productive" style={{ fontSize: '10px', padding: '2px 6px' }}>
                          🏆 {w}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* One Change preview */}
                  {review.oneChange && (
                    <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#fce4a6' }}>
                      <b>One Change:</b> "{review.oneChange}"
                    </p>
                  )}

                  {/* Priorities chips */}
                  {review.priorities.length > 0 && (
                    <div className="p1-priority-chip-row" style={{ marginTop: '4px' }}>
                      {review.priorities.map((p, idx) => (
                        <span key={idx} className="p1-priority-chip" style={{ fontSize: '11px', padding: '3px 8px' }}>
                          <Target size={10} style={{ color: 'var(--gold, #d6a84b)' }} /> {p}
                        </span>
                      ))}
                    </div>
                  )}

                  {review.reflectionNotes && !isEditing && (
                    <p style={{ margin: '6px 0 0', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                      "{review.reflectionNotes}"
                    </p>
                  )}

                  {/* Edit Form */}
                  {isEditing && (
                    <div className="p1-edit-form" style={{ marginTop: '10px' }}>
                      <label>
                        Reflection notes
                        <textarea
                          rows={3}
                          value={editNotes}
                          onChange={e => setEditNotes(e.target.value)}
                        />
                      </label>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                        <button type="button" className="button button-dark" onClick={() => setEditingId(null)}>Cancel</button>
                        <button type="button" className="button button-primary" onClick={() => void handleUpdateReview(review.id)}>Save Changes</button>
                      </div>
                    </div>
                  )}

                  {/* Expanded Detail View */}
                  {isExpanded && !isEditing && (
                    <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: '12px' }}>
                      {review.obstacles && review.obstacles.length > 0 && (
                        <div style={{ marginBottom: '8px' }}>
                          <h4 style={{ fontSize: '11px', color: '#ffb3b3', margin: '0 0 4px' }}>Obstacles encountered:</h4>
                          <ul style={{ margin: 0, paddingLeft: '16px', color: 'var(--text-muted)' }}>
                            {review.obstacles.map((obs, idx) => (
                              <li key={idx}>{obs}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <h4 style={{ fontSize: '12px', color: '#fce4a6', margin: '0 0 6px' }}>Carried forward commitments:</h4>
                      {review.carriedTasks.length > 0 ? (
                        <div style={{ display: 'grid', gap: '4px' }}>
                          {review.carriedTasks.map((ct, idx) => (
                            <div key={idx} style={{ padding: '6px 10px', background: '#0e1124', borderRadius: '6px' }}>
                              <span>{ct.title || ct.taskId}</span>
                              {ct.newDueDate && <small style={{ color: 'var(--muted)', marginLeft: '8px' }}>Rescheduled to: {ct.newDueDate}</small>}
                              {ct.addToDailyPlanDate && <small style={{ color: '#87c99e', marginLeft: '8px' }}>Added to daily plan</small>}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="small-muted">No tasks were carried forward in this review.</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-state" style={{ padding: '24px', textAlign: 'center' }}>
            <Trophy size={24} style={{ margin: '0 auto 8px', color: 'var(--gold, #d6a84b)' }} />
            <strong>No weekly reviews saved yet</strong>
            <p style={{ maxWidth: '440px', margin: '4px auto 0', color: 'var(--muted)', fontSize: '12px' }}>
              When you save your first weekly reflection and next-week plan above, it will be stored locally and accessible here anytime.
            </p>
          </div>
        )}
      </section>

      {/* Tone Guarantee */}
      <div className="p1-note" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', fontSize: '11px', color: 'var(--muted)', marginTop: '16px' }}>
        <ShieldCheck size={16} style={{ color: 'var(--gold, #d6a84b)', flexShrink: 0 }} />
        <span>
          <b>Safe reflection guarantee:</b> Weekly reviews never evaluate productivity with moral scoring, badges of shame, or streak loss. Missing application tracking data is never interpreted as slacking.
        </span>
      </div>
    </>
  );
}

export default function P1Page() {
  const [state, setState] = useState<P1State | null>(null);
  const [tab, setTab] = useState<'relationship' | 'journal' | 'rituals' | 'adventure' | 'review' | 'accessibility' | 'dialogues'>('relationship');
  const [error, setError] = useState('');
  const [voiceCapability, setVoiceCapability] = useState(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const voices = window.speechSynthesis.getVoices?.() || [];
      const localCount = voices.filter(v => v.localService).length;
      return evaluateVoiceCapability(true, localCount);
    }
    return evaluateVoiceCapability(false, 0);
  });

  const load = async () => {
    try {
      setState(await window.cys.p1GetState());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load Scout data.');
    }
  };

  useEffect(() => {
    void load();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const updateVoices = () => {
        const voices = window.speechSynthesis.getVoices?.() || [];
        const localCount = voices.filter(v => v.localService).length;
        setVoiceCapability(evaluateVoiceCapability(true, localCount));
      };
      updateVoices();
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }
  }, []);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed.');
    }
  };

  if (!state) return <div className="page-content"><section className="panel">{error || 'Preparing Scout’s P1 features…'}</section></div>;

  const pref = (key: string) => state.preferences[key];
  const savePref = (key: string, value: unknown) => {
    const root = document.documentElement;
    if (key === 'reducedMotion') {
      root.dataset.cysReducedMotion = String(Boolean(value));
    } else if (key === 'highContrast') {
      root.dataset.cysHighContrast = String(Boolean(value));
    } else if (key === 'textScale') {
      const scale = typeof value === 'number' ? Math.max(80, Math.min(140, value)) : 100;
      root.style.setProperty('--cys-text-scale', String(scale / 100));
    }
    return act(() => window.cys.p1SavePreference(key, value));
  };
  const [showExplainer, setShowExplainer] = useState(false);
  const [explainerData, setExplainerData] = useState<FriendshipExplainer | null>(null);
  const [stylePreview, setStylePreview] = useState<{ sampleGreeting: string; sampleReaction: string } | null>(null);
  const [celebrationToast, setCelebrationToast] = useState<QueuedCelebration | null>(null);

  useEffect(() => {
    const currentStyle = (state?.preferences?.personality as ScoutPersonality) || 'supportive';
    void window.cys.p1GetStylePreview(currentStyle).then(p => setStylePreview(p)).catch(() => {});
    void window.cys.p1PollQueuedCelebration().then(c => {
      if (c) setCelebrationToast(c);
    }).catch(() => {});
  }, [state?.preferences?.personality]);

  const openExplainer = async () => {
    try {
      const data = await window.cys.p1GetFriendshipExplainer();
      setExplainerData(data);
    } catch {}
    setShowExplainer(true);
  };

  const handleSelectStyle = async (newStyle: ScoutPersonality) => {
    try {
      const res = await window.cys.p1SetStyle(newStyle);
      setStylePreview(res.preview);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change Scout personality.');
    }
  };

  const tabs = [
    ['relationship', 'Relationship', HeartHandshake],
    ['journal', 'Journal', BookHeart],
    ['rituals', 'Daily rituals', CalendarCheck],
    ['adventure', 'Adventure', Compass],
    ['review', 'Weekly review', Trophy],
    ['accessibility', 'Personalization', Sparkles],
    ...(typeof process !== 'undefined' && Boolean(process.env && process.env.NODE_ENV !== 'production')
      ? [['dialogues', 'Dialogue Tool (Dev)', Terminal] as const]
      : [])
  ] as const;
  const rel = state.relationship;

  return (
    <div className="page-content p1-page">
      <div className="page-heading">
        <div className="eyebrow">P1 · SCOUT GROWS WITH YOU</div>
        <h1>A companion with continuity.</h1>
        <p>Scout remembers what you choose to save, shares your rituals and celebrates real progress. Everything stays on this device. No AI or cloud service.</p>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {/* Queued Level-Up Celebration Banner */}
      {celebrationToast && (
        <div className="celebration-banner-card" style={{ padding: '16px', borderRadius: '12px', background: 'linear-gradient(135deg, rgba(214, 168, 75, 0.15), rgba(40, 30, 20, 0.4))', border: '1px solid var(--gold, #d6a84b)', marginBottom: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Sparkles size={24} style={{ color: 'var(--gold, #d6a84b)' }} />
            <div>
              <strong style={{ display: 'block', fontSize: '14px', color: '#fff' }}>{celebrationToast.title}</strong>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{celebrationToast.description}</span>
            </div>
          </div>
          <button className="p0-action-button" onClick={() => setCelebrationToast(null)}>Acknowledge</button>
        </div>
      )}

      {/* Friendship Explainer Modal */}
      {showExplainer && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="explainer-title" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'grid', placeItems: 'center', zIndex: 1000, padding: '20px' }}>
          <div className="modal-panel" style={{ background: '#191d34', border: '1px solid var(--line, #333a5c)', borderRadius: '14px', padding: '24px', maxWidth: '580px', width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Heart size={20} style={{ color: 'var(--gold, #d6a84b)' }} />
                <h3 id="explainer-title" style={{ margin: 0, fontSize: '18px' }}>{explainerData?.title || "How Scout's Friendship Grows"}</h3>
              </div>
              <button className="icon-button" onClick={() => setShowExplainer(false)} aria-label="Close explainer"><X size={18} /></button>
            </div>

            <div style={{ display: 'grid', gap: '10px', fontSize: '13px', lineHeight: '1.5', color: 'var(--text-muted)' }}>
              {(explainerData?.principles || [
                "Points come only from real, positive actions: completed focus sessions, honest reflections, finished tasks, and restorative breaks.",
                "Points never decrease. Scout never loses affection, guilts you, or monitors streaks.",
                "Missed days never penalize you. When you return after time away, Scout simply welcomes you back warmly.",
                "A daily cap of 100 points ensures you can never grind friendship. Sustainable pacing is what matters.",
                "Level-ups unlock Basecamp decorations, new dialogue branches, and companion expressions."
              ]).map((p, idx) => (
                <div key={idx} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <Check size={16} style={{ color: '#87c99e', flexShrink: 0, marginTop: '3px' }} />
                  <span>{p}</span>
                </div>
              ))}
            </div>

            <h4 style={{ margin: '18px 0 10px', fontSize: '14px', color: 'var(--text)' }}>Friendship Levels & Thresholds</h4>
            <div style={{ display: 'grid', gap: '8px' }}>
              {(explainerData?.levelThresholds || [
                { level: 1, title: 'New Friend', minPoints: 0, description: 'Starting place' },
                { level: 2, title: 'Trail Buddy', minPoints: 100, description: 'Quiet focus rhythm' },
                { level: 3, title: 'Campmate', minPoints: 300, description: 'Dependable desktop presence' },
                { level: 4, title: 'Trusted Partner', minPoints: 600, description: 'Deep mutual bond' },
                { level: 5, title: 'Basecamp Legend', minPoints: 1000, description: 'Enduring dedication' }
              ]).map(t => (
                <div key={t.level} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255,255,255,0.03)', borderRadius: '8px', fontSize: '12px' }}>
                  <span><strong>Level {t.level}: {t.title}</strong> — {t.description}</span>
                  <span style={{ color: 'var(--gold, #d6a84b)', fontWeight: 600 }}>{t.minPoints} pts</span>
                </div>
              ))}
            </div>

            <div style={{ marginTop: '20px', textAlign: 'right' }}>
              <button className="p0-action-button" onClick={() => setShowExplainer(false)}>Understood</button>
            </div>
          </div>
        </div>
      )}

      <div className="p1-tabs">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} className={tab === id ? 'selected' : ''} onClick={() => setTab(id)}>
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      {tab === 'relationship' && (
        <>
          <section className="panel p1-hero">
            <img src="./assets/scout-hero.jpg" alt="Scout" />
            <div>
              <div className="eyebrow">RELATIONSHIP LEVEL {rel?.tier ?? 1} · {rel?.tierTitle?.toUpperCase() ?? 'NEW FRIEND'}</div>
              <h2>{rel?.tierTitle ?? 'New Friend'}</h2>
              <p>{rel?.tierDescription ?? 'Scout is observing your rhythm and getting to know your style.'}</p>

              {/* Points counter and daily cap meter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', margin: '12px 0 8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '15px', fontWeight: 600, color: 'var(--gold, #d6a84b)' }}>
                  {rel?.points ?? 0} total points
                </span>
                <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                  {rel?.dailyPointsToday ?? 0} / {rel?.dailyPointCap ?? 100} daily points earned today
                </span>
                <button
                  className="link-button"
                  onClick={() => void openExplainer()}
                  style={{ fontSize: '12px', color: '#9bb2ff', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                >
                  How friendship grows
                </button>
              </div>

              <div className="milestone-progress" style={{ margin: '6px 0', height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                <i style={{ display: 'block', height: '100%', width: `${rel?.progressPercent ?? 0}%`, background: 'var(--gold, #d6a84b)' }} />
              </div>

              <small style={{ color: 'var(--muted)', fontSize: '11px' }}>
                {rel?.nextTierPointsNeeded ? `${rel.nextTierPointsNeeded} points to next level` : 'Maximum bond level reached!'} · {rel?.milestonesEarned ?? 0} milestones unlocked
              </small>
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">YOUR SCOUT · YOUR PACE</div>
                <h3>Personality & interaction settings</h3>
              </div>
            </div>

            {/* Personality Style Picker with 4 styles */}
            <div style={{ marginTop: '12px' }}>
              <span style={{ fontSize: '12px', color: 'var(--muted)', display: 'block', marginBottom: '8px' }}>
                Choose Scout's personality tone (changes take effect immediately):
              </span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                {(['supportive', 'concise', 'playful', 'cheeky'] as ScoutPersonality[]).map(s => {
                  const active = (state.preferences.personality ?? 'supportive') === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void handleSelectStyle(s)}
                      style={{
                        padding: '10px 14px',
                        borderRadius: '8px',
                        background: active ? 'rgba(214, 168, 75, 0.15)' : 'rgba(255,255,255,0.03)',
                        border: active ? '1px solid var(--gold, #d6a84b)' : '1px solid rgba(255,255,255,0.08)',
                        color: active ? 'var(--gold, #d6a84b)' : 'var(--text)',
                        fontWeight: active ? 600 : 400,
                        cursor: 'pointer',
                        textAlign: 'left'
                      }}
                    >
                      <div style={{ textTransform: 'capitalize' }}>{s}</div>
                      <div style={{ fontSize: '10px', color: 'var(--muted)', marginTop: '2px' }}>
                        {s === 'supportive' && 'Calm & compassionate'}
                        {s === 'concise' && 'Brief & efficient'}
                        {s === 'playful' && 'Fun & energetic 🐾'}
                        {s === 'cheeky' && 'Warm wit & banter 😉'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Sample Preview Card */}
              {stylePreview && (
                <div style={{ marginTop: '14px', padding: '12px 14px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <span style={{ fontSize: '11px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '6px' }}>
                    Sample dialogue in this style:
                  </span>
                  <div style={{ fontSize: '13px', fontStyle: 'italic', color: 'var(--text)' }}>
                    &ldquo;{stylePreview.sampleGreeting}&rdquo;
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '6px' }}>
                    Reaction: &ldquo;{stylePreview.sampleReaction}&rdquo;
                  </div>
                </div>
              )}
            </div>

            <div className="p1-fields" style={{ marginTop: '16px' }}>
              <label>
                Interaction frequency
                <select value={String(pref('interactionFrequency') ?? 'normal')} onChange={e => void savePref('interactionFrequency', e.target.value)}>
                  <option value="low">Low · only important moments</option>
                  <option value="normal">Balanced</option>
                  <option value="high">Frequent check-ins</option>
                </select>
              </label>
            </div>
            <div className="p1-toggle-row" style={{ marginTop: '12px' }}>
              <span>Enable relationship progression & milestone rewards</span>
              <button className={`switch ${pref('progressionEnabled') !== false ? 'on' : ''}`} onClick={() => void savePref('progressionEnabled', pref('progressionEnabled') === false)}>
                <i />
              </button>
            </div>
            <p className="small-muted" style={{ marginTop: '8px' }}>
              Disabling progression keeps Scout's basic companionship interactions active without advancing levels or displaying milestone celebrations.
            </p>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">RELATIONSHIP HISTORY & ACHIEVEMENTS</div>
                <h3>Milestones earned with Scout</h3>
              </div>
              <span className="p0-count">{state.milestones?.length ?? 0} earned</span>
            </div>
            {state.milestones?.length ? (
              <div className="routine-history-list">
                {state.milestones.map(m => (
                  <div className="p0-task-row" key={m.code}>
                    <div className="p0-task-main">
                      <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Trophy size={14} style={{ color: 'var(--gold, #d6a84b)' }} /> {m.title}
                      </strong>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{m.description}</span>
                      <small style={{ color: 'var(--muted)' }}>
                        Earned {new Date(m.earned_at).toLocaleDateString()} · Action: {m.trigger_event.replace(/_/g, ' ')}
                      </small>
                    </div>
                    <span className="category-tag productive">Tier {m.tier}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state" style={{ padding: '24px', textAlign: 'center' }}>
                <Trophy size={24} style={{ margin: '0 auto 8px', color: 'var(--gold, #d6a84b)' }} />
                <strong>No relationship milestones earned yet</strong>
                <p style={{ maxWidth: '480px', margin: '6px auto' }}>
                  Complete a focus sprint, check off a task, or finish a daily ritual to strengthen your bond with Scout. Milestones never expire or decrease.
                </p>
              </div>
            )}
          </section>

          <div className="p1-note" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', fontSize: '12px', color: 'var(--muted)', margin: '16px 0' }}>
            <ShieldCheck size={16} />
            <span>Tone boundary guarantee: Scout never guilt-trips, tracks streaks, or penalizes days off. Raw screen time is never rewarded.</span>
          </div>

          <section className="panel">
            <h3>Companion interaction</h3>
            <p>Use the floating Scout for existing focus, break, motivation and celebration actions. The settings below control optional sensory behaviour.</p>
            <div className="p1-toggle-row">
              <span>Sound effects</span>
              <button className={`switch ${pref('soundEnabled') ? 'on' : ''}`} onClick={() => void savePref('soundEnabled', !pref('soundEnabled'))}>
                <i />
              </button>
            </div>
            <div className="p1-toggle-row">
              <span>Voice lines (reserved for local/system speech integration)</span>
              <button className={`switch ${pref('voiceEnabled') ? 'on' : ''}`} onClick={() => void savePref('voiceEnabled', !pref('voiceEnabled'))}>
                <i />
              </button>
            </div>
            <p className="small-muted">Voice is a preference flag in this release; no voice engine is bundled or claimed to be active.</p>

            <div style={{ marginTop: '14px', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '12px' }}>
              <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'block', marginBottom: '8px' }}>
                SCOUT GESTURES (COMPANION WINDOW & SHORTCUTS)
              </span>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="button button-light"
                  onClick={() => void window.cys.companionGesture?.('pet')}
                  title="Pet Scout (Keyboard: 1)"
                >
                  🐾 Pet Scout (1)
                </button>
                <button
                  type="button"
                  className="button button-light"
                  onClick={() => void window.cys.companionGesture?.('highfive')}
                  title="High-five Scout (Keyboard: 2)"
                >
                  ✋ High-five (2)
                </button>
                <button
                  type="button"
                  className="button button-light"
                  onClick={() => void window.cys.companionGesture?.('stretch')}
                  title="Take a breath & stretch (Keyboard: 3)"
                >
                  🧘 Stretch & Breathe (3)
                </button>
                <button
                  type="button"
                  className="button button-light"
                  onClick={() => void window.cys.companionGesture?.('listen')}
                  title="Ask Scout to listen (Keyboard: 4)"
                >
                  👂 Ask to Listen (4)
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      {tab === 'journal' && <JournalSection onStateUpdated={load} />}

      {tab === 'rituals' && <RitualsSection state={state} onStateUpdated={load} />}

      {tab === 'adventure' && <BasecampSection state={state} onStateUpdated={load} />}

      {tab === 'review' && <WeeklyReviewSection onStateUpdated={load} />}

      {tab === 'accessibility' && (
        <>
          <section className="panel">
            <div className="eyebrow">SENSORY & SOUND EFFECTS</div>
            <h2>Audio feedback & alerts</h2>
            <p>Gentle, synthesized sounds to support your focus rhythm without startling you. All audio is rendered locally using the Web Audio API.</p>

            <div className="p1-toggle-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Volume2 size={16} style={{ color: 'var(--gold, #d6a84b)' }} />
                <span>Master sound effects</span>
              </div>
              <button className={`switch ${pref('soundEnabled') !== false ? 'on' : ''}`} onClick={() => void savePref('soundEnabled', pref('soundEnabled') === false)}>
                <i />
              </button>
            </div>

            {pref('soundEnabled') !== false && (
              <>
                <label className="p1-scale" style={{ marginTop: '14px', maxWidth: '100%' }}>
                  Master volume · {String(pref('soundVolume') ?? 70)}%
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={Number(pref('soundVolume') ?? 70)}
                    onChange={e => void savePref('soundVolume', Number(e.target.value))}
                  />
                </label>

                <div style={{ marginTop: '16px' }}>
                  <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'block', marginBottom: '8px' }}>
                    SOUND CATEGORIES
                  </span>
                  <div style={{ display: 'grid', gap: '8px' }}>
                    <div className="p1-toggle-row" style={{ padding: '8px 0' }}>
                      <span style={{ fontSize: '12px' }}>Focus sprint start & timer chimes</span>
                      <button className={`switch ${pref('soundCategoryFocus') !== false ? 'on' : ''}`} onClick={() => void savePref('soundCategoryFocus', pref('soundCategoryFocus') === false)}>
                        <i />
                      </button>
                    </div>
                    <div className="p1-toggle-row" style={{ padding: '8px 0' }}>
                      <span style={{ fontSize: '12px' }}>Break & rest chimes</span>
                      <button className={`switch ${pref('soundCategoryBreak') !== false ? 'on' : ''}`} onClick={() => void savePref('soundCategoryBreak', pref('soundCategoryBreak') === false)}>
                        <i />
                      </button>
                    </div>
                    <div className="p1-toggle-row" style={{ padding: '8px 0' }}>
                      <span style={{ fontSize: '12px' }}>Milestone & session completion fanfare</span>
                      <button className={`switch ${pref('soundCategoryMilestone') !== false ? 'on' : ''}`} onClick={() => void savePref('soundCategoryMilestone', pref('soundCategoryMilestone') === false)}>
                        <i />
                      </button>
                    </div>
                    <div className="p1-toggle-row" style={{ padding: '8px 0' }}>
                      <span style={{ fontSize: '12px' }}>Petting & gesture interactions</span>
                      <button className={`switch ${pref('soundCategoryInteraction') !== false ? 'on' : ''}`} onClick={() => void savePref('soundCategoryInteraction', pref('soundCategoryInteraction') === false)}>
                        <i />
                      </button>
                    </div>
                    <div className="p1-toggle-row" style={{ padding: '8px 0' }}>
                      <span style={{ fontSize: '12px' }}>Gentle distraction nudges</span>
                      <button className={`switch ${pref('soundCategoryNudge') !== false ? 'on' : ''}`} onClick={() => void savePref('soundCategoryNudge', pref('soundCategoryNudge') === false)}>
                        <i />
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="p1-note" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 14px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', fontSize: '11px', color: 'var(--muted)', marginTop: '14px' }}>
              <ShieldCheck size={14} style={{ color: 'var(--gold, #d6a84b)' }} />
              <span>Quiet hours & companion mute strictly suppress all sounds regardless of category settings.</span>
            </div>
          </section>

          <section className="panel" style={{ marginTop: '16px' }}>
            <div className="eyebrow">SCOUT ANIMATION & EXPRESSION</div>
            <h2>Companion personality presentation</h2>
            <p>Configure how Scout animates when idling on your screen, and customize facial expression responsiveness.</p>

            <div className="p1-fields" style={{ marginTop: '12px' }}>
              <label>
                Idle animation style
                <select
                  value={String(pref('idleAnimation') ?? 'subtle')}
                  onChange={e => void savePref('idleAnimation', e.target.value)}
                >
                  <option value="subtle">Subtle · gentle breathing rhythm</option>
                  <option value="playful">Playful · breathing with occasional ear tilt</option>
                  <option value="none">None · completely static image</option>
                </select>
              </label>

              <label>
                Expression style
                <select
                  value={String(pref('expressionStyle') ?? 'expressive')}
                  onChange={e => void savePref('expressionStyle', e.target.value)}
                >
                  <option value="expressive">Expressive · full range of 8 emotions</option>
                  <option value="calm">Calm · subdued, gentle reactions</option>
                  <option value="minimal">Minimal · simple calm / resting states</option>
                </select>
              </label>
            </div>
          </section>

          <section className="panel" style={{ marginTop: '16px' }}>
            <div className="eyebrow">VOICE & SPEECH INTEGRATION</div>
            <h2>Local voice capability</h2>
            <p>CaughtYouSlacking strictly prohibits cloud speech services and never accesses your microphone or records audio.</p>

            <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#11152d', border: '1px solid var(--line, #303653)', marginTop: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                <div>
                  <strong style={{ display: 'block', fontSize: '13px', color: voiceCapability.available ? '#87c99e' : '#ffd477' }}>
                    Engine: {voiceCapability.engineName}
                  </strong>
                  <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'block', marginTop: '2px' }}>
                    {voiceCapability.reason}
                  </span>
                </div>
                <span className={`category-tag ${voiceCapability.available ? 'productive' : 'neutral'}`}>
                  {voiceCapability.available ? 'Local Synthesizer Ready' : 'Engine Unavailable'}
                </span>
              </div>

              <div className="p1-toggle-row" style={{ marginTop: '12px', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '12px' }}>
                <span>Enable spoken voice lines</span>
                <button
                  className={`switch ${pref('voiceEnabled') && voiceCapability.available ? 'on' : ''}`}
                  disabled={!voiceCapability.available}
                  onClick={() => {
                    if (voiceCapability.available) {
                      void savePref('voiceEnabled', !pref('voiceEnabled'));
                    }
                  }}
                  title={!voiceCapability.available ? 'Spoken voice requires a consented local offline synthesizer.' : 'Toggle spoken voice lines'}
                >
                  <i />
                </button>
              </div>
              {!voiceCapability.available && (
                <small style={{ color: 'var(--muted)', fontSize: '10px', display: 'block', marginTop: '4px' }}>
                  Voice remains safely disabled because no offline local voice engine is present.
                </small>
              )}
            </div>
          </section>

          <section className="panel" style={{ marginTop: '16px' }}>
            <div className="eyebrow">ACCESSIBILITY & DISPLAY</div>
            <h2>Visual accessibility</h2>
            <div className="p1-toggle-row">
              <span>Reduce motion (disables transforms & keyframe animations)</span>
              <button className={`switch ${pref('reducedMotion') ? 'on' : ''}`} onClick={() => void savePref('reducedMotion', !pref('reducedMotion'))}>
                <i />
              </button>
            </div>
            <div className="p1-toggle-row">
              <span>High contrast preference</span>
              <button className={`switch ${pref('highContrast') ? 'on' : ''}`} onClick={() => void savePref('highContrast', !pref('highContrast'))}>
                <i />
              </button>
            </div>
            <label className="p1-scale" style={{ maxWidth: '100%', marginTop: '12px' }}>
              Text scale · {String(pref('textScale') ?? 100)}%
              <input type="range" min="80" max="140" step="5" value={Number(pref('textScale') ?? 100)} onChange={e => void savePref('textScale', Number(e.target.value))} />
            </label>
            <p className="small-muted" style={{ marginTop: '10px' }}>
              These preferences are persisted locally. Reduced-motion immediately suppresses companion keyframe loops and transforms.
            </p>
          </section>
        </>
      )}

      {tab === 'dialogues' && <DialoguePreviewTool />}
    </div>
  );
}

