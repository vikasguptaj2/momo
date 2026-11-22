import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, BriefcaseBusiness, Check, CheckCircle2, Circle, Clock3, FolderKanban, Plus, Save, ShieldCheck, Sparkles, Trash2, UserRound, Zap, RotateCcw, History, Archive, ArchiveRestore, Search, AlertTriangle, X, ChevronUp, ChevronDown, Star, Play } from 'lucide-react';
import type { CommunicationStyle, DailyPlan, MoodCheckin, MoodValue, ProjectRecord, RoutineRecord, RoutineRun, RoutineStep, RoutineStepKind, TaskPriority, TaskRecord, TaskStatus, TaskHistoryItem, TaskListOptions, UserProfile, FocusSession, UpdateTaskInput, UpdateProjectInput, BreakSession, InteractionFrequency, WorkRhythm } from '../shared/types.js';
import { getZonedTimeParts, isWithinQuietHours, isWithinWorkHours, isWithinBreakWindow } from '../shared/schedule.js';
import { AccessibleModal } from './accessibility.js';
import { AdaptationCentre } from './AdaptationCentre.js';

const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const fmtMinutes = (value: number | null | undefined) => value ? `${value} min` : 'No estimate';

export function MissionsPage() {
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [plan, setPlan] = useState<DailyPlan | null>(null);
  const [tab, setTab] = useState<'missions'|'tasks'|'projects'>('missions');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [estimatedMinutes, setEstimatedMinutes] = useState('30');
  const [dueDate, setDueDate] = useState('');
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [primaryTaskId, setPrimaryTaskId] = useState<string | null>(null);
  const [subtaskFor, setSubtaskFor] = useState<string | null>(null);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [makeNewTaskPrimary, setMakeNewTaskPrimary] = useState(false);

  // P0.2 Task filtering, sorting, history and project deletion states
  const [taskSearch, setTaskSearch] = useState('');
  const [filterProject, setFilterProject] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterDueDate, setFilterDueDate] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<'manual'|'priority'|'due_date'|'updated'|'created'>('manual');
  const [historyTask, setHistoryTask] = useState<TaskRecord | null>(null);
  const [historyItems, setHistoryItems] = useState<TaskHistoryItem[]>([]);
  const [deletingProject, setDeletingProject] = useState<ProjectRecord | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState<string>('');

  const refresh = async () => {
    const listOpts: TaskListOptions = {
      isArchived: showArchived,
      projectId: filterProject === 'all' ? undefined : (filterProject === 'unassigned' ? null : filterProject),
      status: filterStatus === 'all' ? undefined : filterStatus as TaskStatus,
      priority: filterPriority === 'all' ? undefined : filterPriority as TaskPriority,
      dueDate: filterDueDate === 'all' ? undefined : filterDueDate as never,
      search: taskSearch.trim() || undefined,
      sortBy,
      limit: 300
    };
    const [nextTasks, nextProjects, nextPlan] = await Promise.all([
      window.cys.tasksList(listOpts),
      window.cys.listProjects(true),
      window.cys.getDailyPlan()
    ]);
    setTasks(nextTasks);
    setProjects(nextProjects);
    setPlan(nextPlan);
    setPrimaryTaskId(nextPlan.primaryTaskId);
    setSelectedIds(nextPlan.items.map(item => item.taskId));
  };

  useEffect(() => {
    void refresh().catch(e => setError(e instanceof Error ? e.message : 'Could not load missions.'));
  }, [showArchived, filterProject, filterStatus, filterPriority, filterDueDate, taskSearch, sortBy]);

  const activeTasks = useMemo(() => tasks.filter(task => !task.isArchived && !['completed','cancelled'].includes(task.status ?? 'todo')), [tasks]);
  const completedCount = plan?.items.filter(item => item.status === 'completed').length ?? 0;
  const perform = async (fn: () => Promise<unknown>) => { setBusy(true); setError(''); try { await fn(); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : 'The action could not be completed.'); } finally { setBusy(false); } };

  const createTask = (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    void perform(async () => {
      const newTask = await window.cys.createTask({
        title: title.trim(),
        description: description.trim(),
        projectId: projectId || null,
        priority,
        estimatedMinutes: estimatedMinutes ? Number(estimatedMinutes) : null,
        dueAt: dueDate ? new Date(`${dueDate}T23:59:00`).toISOString() : null
      });
      const nextIds = [...selectedIds, newTask.id];
      if (nextIds.length > 30) {
        setError('A daily plan can contain at most 30 tasks.');
        return;
      }
      const nextPrimary = (makeNewTaskPrimary || !primaryTaskId) ? newTask.id : primaryTaskId;
      setSelectedIds(nextIds);
      setPrimaryTaskId(nextPrimary);
      await window.cys.saveDailyPlan({
        date: plan?.date ?? localDate(),
        primaryTaskId: nextPrimary,
        taskIds: nextIds
      });
      setTitle('');
      setDescription('');
      setDueDate('');
      setMakeNewTaskPrimary(false);
    });
  };

  const addLibraryTaskToPlan = (taskId: string) => {
    if (selectedIds.includes(taskId)) return;
    if (selectedIds.length >= 30) {
      setError('A daily plan can contain at most 30 tasks. Remove a mission before adding another.');
      return;
    }
    const nextIds = [...selectedIds, taskId];
    const nextPrimary = !primaryTaskId ? taskId : primaryTaskId;
    setSelectedIds(nextIds);
    setPrimaryTaskId(nextPrimary);
    void perform(() => window.cys.saveDailyPlan({
      date: plan?.date ?? localDate(),
      primaryTaskId: nextPrimary,
      taskIds: nextIds
    }));
  };

  const removePlanItem = (taskId: string) => {
    const nextIds = selectedIds.filter(id => id !== taskId);
    const nextPrimary = primaryTaskId === taskId ? null : primaryTaskId;
    setSelectedIds(nextIds);
    setPrimaryTaskId(nextPrimary);
    void perform(() => window.cys.saveDailyPlan({
      date: plan?.date ?? localDate(),
      primaryTaskId: nextPrimary,
      taskIds: nextIds
    }));
  };

  const togglePrimary = (taskId: string) => {
    const nextPrimary = primaryTaskId === taskId ? null : taskId;
    setPrimaryTaskId(nextPrimary);
    void perform(() => window.cys.saveDailyPlan({
      date: plan?.date ?? localDate(),
      primaryTaskId: nextPrimary,
      taskIds: selectedIds
    }));
  };

  const moveMission = (index: number, direction: -1 | 1) => {
    if (!plan || !plan.items) return;
    const items = [...plan.items];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= items.length) return;
    const temp = items[index]!;
    items[index] = items[targetIdx]!;
    items[targetIdx] = temp;
    const nextIds = items.map(it => it.taskId);
    setSelectedIds(nextIds);
    void perform(() => window.cys.saveDailyPlan({
      date: plan.date,
      primaryTaskId,
      taskIds: nextIds
    }));
  };

  const toggleMissionCompletion = (taskId: string, currentStatus: TaskStatus) => {
    void perform(async () => {
      if (currentStatus === 'completed') {
        await window.cys.reopenTask(taskId);
      } else {
        await window.cys.completeTask(taskId);
      }
    });
  };

  const carryForward = () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const fromDate = `${yesterday.getFullYear()}-${String(yesterday.getMonth()+1).padStart(2,'0')}-${String(yesterday.getDate()).padStart(2,'0')}`;
    void perform(() => window.cys.carryForwardDailyPlan(fromDate));
  };
  const createSubtask = (parent: TaskRecord) => { if (!subtaskTitle.trim()) return; void perform(async () => { await window.cys.createTask({ title: subtaskTitle.trim(), projectId: parent.projectId ?? null, parentTaskId: parent.id, priority: parent.priority ?? 'medium' }); setSubtaskTitle(''); setSubtaskFor(null); }); };
  const savePlan = () => void perform(async () => { await window.cys.saveDailyPlan({ date: plan?.date ?? localDate(), primaryTaskId, taskIds: selectedIds }); });

  const viewHistory = async (task: TaskRecord) => {
    setHistoryTask(task);
    try {
      const items = await window.cys.getTaskHistory(task.id);
      setHistoryItems(items);
    } catch {
      setHistoryItems([]);
    }
  };

  const handleDeleteProjectClick = (project: ProjectRecord) => {
    if ((project.taskCount ?? 0) > 0) {
      setDeletingProject(project);
      setReassignTargetId('');
    } else {
      if (window.confirm(`Delete project "${project.name}"?`)) {
        void perform(() => window.cys.deleteProject(project.id));
      }
    }
  };

  const handleConfirmReassignDelete = () => {
    if (!deletingProject) return;
    void perform(async () => {
      await window.cys.deleteProject(deletingProject.id, { reassignToProjectId: reassignTargetId || null });
      setDeletingProject(null);
    });
  };

  return <div className="page-content p0-page">
    <div className="page-heading"><div><div className="eyebrow">PLAN WITH SCOUT</div><h1>Make a plan worth showing up for.</h1><p>Turn projects into small, finishable missions. Choose one primary outcome for today.</p></div><div className="p0-heading-art"><img src="./assets/scout-hero.jpg" alt="Scout"/></div></div>
    {error && <div className="error-banner">{error}<button onClick={() => setError('')}>×</button></div>}
    <div className="p0-tabs"><button className={tab==='missions'?'active':''} onClick={()=>setTab('missions')}>Daily missions</button><button className={tab==='tasks'?'active':''} onClick={()=>setTab('tasks')}>Task library</button><button className={tab==='projects'?'active':''} onClick={()=>setTab('projects')}>Projects</button></div>
    {tab === 'missions' && <>
      <section className="panel p0-panel">
        <div className="p0-panel-head">
          <div>
            <div className="eyebrow">TODAY'S MISSION BOARD · {new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</div>
            <h3>Your daily execution focus</h3>
            <p style={{margin:'4px 0 0',fontSize:'13px',color:'var(--text-muted,#64748b)'}}>
              {completedCount === (plan?.items.length ?? 0) && (plan?.items.length ?? 0) > 0
                ? 'All planned outcomes completed for today. Time to celebrate focus and protect your recovery.'
                : completedCount > 0
                ? `${completedCount} of ${plan?.items.length ?? 0} outcomes finished. Steady momentum—one session at a time.`
                : plan?.items.length
                ? `${plan.items.length} outcome(s) planned. Clarity of intention creates flow.`
                : 'Your board is open. Select up to 30 tasks from your library or add your primary mission below.'}
            </p>
          </div>
          <div className="p0-header-actions">
            <button className="button button-light" onClick={carryForward} disabled={busy}>Carry forward unfinished</button>
            <div className="p0-count">{completedCount}/{plan?.items.length ?? 0} finished</div>
          </div>
        </div>

        <div className="p0-progress"><i style={{width:`${plan?.items.length ? (completedCount/plan.items.length)*100 : 0}%`}}/></div>

        {/* Primary Mission Card */}
        {(() => {
          const primaryItem = plan?.items.find(i => i.taskId === primaryTaskId);
          if (!primaryItem) return null;
          return (
            <div className="primary-mission-card" style={{border:'2px solid var(--accent,#D6A84B)',borderRadius:'8px',padding:'16px',background:'var(--accent-bg,rgba(214,168,75,0.06))',margin:'16px 0'}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'8px'}}>
                <span style={{display:'inline-flex',alignItems:'center',gap:'5px',fontWeight:700,fontSize:'12px',textTransform:'uppercase',color:'var(--accent,#D6A84B)'}}>
                  <Star size={15} fill="currentColor"/> PRIMARY OUTCOME
                </span>
                <button className="button button-light" style={{padding:'2px 8px',fontSize:'11px'}} onClick={()=>togglePrimary(primaryItem.taskId)}>Clear primary</button>
              </div>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:'12px'}}>
                <div style={{flex:1}}>
                  <h4 style={{margin:'0 0 6px',fontSize:'17px',textDecoration:primaryItem.status==='completed'?'line-through':'none'}}>
                    {primaryItem.title}
                  </h4>
                  <div style={{display:'flex',gap:'8px',flexWrap:'wrap',fontSize:'12px',color:'var(--text-muted,#64748b)'}}>
                    <span>{projects.find(p=>p.id===primaryItem.projectId)?.name ?? 'Personal'}</span>
                    <span>·</span>
                    <span style={{textTransform:'capitalize'}}>{primaryItem.priority} priority</span>
                    <span>·</span>
                    <span>{fmtMinutes(primaryItem.estimatedMinutes)}</span>
                    {primaryItem.dueAt && <><span>·</span><span>Due {new Date(primaryItem.dueAt).toLocaleDateString()}</span></>}
                  </div>
                </div>
                <div style={{display:'flex',gap:'6px',alignItems:'center'}}>
                  <button className="button button-dark" onClick={()=>toggleMissionCompletion(primaryItem.taskId, primaryItem.status)} title="Toggle completion">
                    {primaryItem.status==='completed' ? <RotateCcw size={14}/> : <Check size={14}/>} {primaryItem.status==='completed' ? 'Reopen' : 'Done'}
                  </button>
                  <button className="icon-button" onClick={()=>removePlanItem(primaryItem.taskId)} title="Remove from today's plan"><Trash2 size={15}/></button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Additional Missions List with Reorder Controls */}
        {(!plan?.items || plan.items.length === 0) && (
          <div className="empty-state" style={{ margin: '20px 0' }}>
            <div><Star size={22} /></div>
            <strong>No missions selected for today</strong>
            <p>A daily mission gives your attention somewhere clear to go. Add your primary outcome above or pick from your task library below.</p>
          </div>
        )}
        <div className="mission-list" style={{display:'flex',flexDirection:'column',gap:'8px',marginTop:'12px'}}>
          {plan?.items.filter(item => item.taskId !== primaryTaskId && item.status !== 'completed').map((item, index, arr) => (
            <div className="p0-task-row" key={item.taskId} style={{display:'flex',alignItems:'center',gap:'10px',padding:'10px 14px',background:'var(--card-bg,#f8fafc)',borderRadius:'6px',border:'1px solid var(--border-color,#e2e8f0)'}}>
              <button className="mission-check" onClick={()=>toggleMissionCompletion(item.taskId, item.status)} aria-label={`Mark ${item.title} complete`} style={{background:'none',border:'none',cursor:'pointer',padding:0,color:'var(--text-muted,#64748b)'}}>
                <Circle size={18}/>
              </button>
              <div className="mission-task-copy" style={{flex:1}}>
                <strong style={{display:'block',fontSize:'14px'}}>{item.title}</strong>
                <span style={{fontSize:'12px',color:'var(--text-muted,#64748b)'}}>
                  {projects.find(p=>p.id===item.projectId)?.name ?? 'Personal'} · {item.priority} priority · {fmtMinutes(item.estimatedMinutes)}
                  {item.dueAt ? ` · Due ${new Date(item.dueAt).toLocaleDateString()}` : ''}
                </span>
              </div>
              <button className="icon-button" title="Make primary mission" onClick={()=>togglePrimary(item.taskId)} style={{color:'var(--text-muted,#64748b)'}}>
                <Star size={15}/>
              </button>
              {/* Accessible Reorder Buttons */}
              <div style={{display:'flex',flexDirection:'column',gap:'2px'}}>
                <button className="icon-button" disabled={index === 0} title="Move mission up" aria-label={`Move mission "${item.title}" up`} onClick={()=>moveMission(index, -1)} style={{padding:'2px'}}>
                  <ChevronUp size={14}/>
                </button>
                <button className="icon-button" disabled={index === arr.length - 1} title="Move mission down" aria-label={`Move mission "${item.title}" down`} onClick={()=>moveMission(index, 1)} style={{padding:'2px'}}>
                  <ChevronDown size={14}/>
                </button>
              </div>
              <button className="icon-button" title="Remove from today" onClick={()=>removePlanItem(item.taskId)}>
                <X size={15}/>
              </button>
            </div>
          ))}

          {!plan?.items.length && (
            <div style={{padding:'24px',textAlign:'center',background:'var(--card-bg,#f8fafc)',borderRadius:'8px',border:'1px dashed var(--border-color,#e2e8f0)',margin:'12px 0'}}>
              <p style={{margin:'0 0 6px',fontWeight:600,fontSize:'14px'}}>Your mission board is open for today.</p>
              <p style={{fontSize:'13px',color:'var(--text-muted,#64748b)',margin:0}}>
                Select from your existing tasks below or quick-add your primary mission to get started.
              </p>
            </div>
          )}
        </div>

        {/* Completed Missions Today */}
        {(plan?.items.filter(item => item.status === 'completed').length ?? 0) > 0 && (
          <div className="completed-missions" style={{marginTop:'20px'}}>
            <div className="eyebrow">COMPLETED OUTCOMES TODAY</div>
            <div style={{display:'flex',flexDirection:'column',gap:'6px',marginTop:'8px'}}>
              {plan?.items.filter(item => item.status === 'completed').map(item => (
                <div key={item.taskId} className="completed-mission-row" style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'8px 12px',background:'var(--card-bg,#f8fafc)',borderRadius:'6px',opacity:0.8}}>
                  <div style={{display:'flex',alignItems:'center',gap:'8px'}}>
                    <CheckCircle2 size={16} style={{color:'var(--success,#10B981)'}}/>
                    <span style={{textDecoration:'line-through',fontSize:'13px'}}>{item.title}</span>
                  </div>
                  <div style={{display:'flex',gap:'6px'}}>
                    <button className="button button-light" style={{padding:'2px 8px',fontSize:'11px'}} onClick={()=>toggleMissionCompletion(item.taskId, item.status)}>
                      <RotateCcw size={12}/> Reopen
                    </button>
                    <button className="icon-button" title="Remove from today" onClick={()=>removePlanItem(item.taskId)}>
                      <X size={14}/>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Quick Add from Mission Board */}
      <section className="panel p0-panel">
        <div className="eyebrow">QUICK ADD TO TODAY'S BOARD</div>
        <h3>Create an outcome and add it directly to today's plan</h3>
        <form className="p0-form-grid" onSubmit={createTask}>
          <label>Task title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Finish the login flow" maxLength={160}/></label>
          <label>Project<select value={projectId} onChange={e=>setProjectId(e.target.value)}><option value="">Personal / no project</option>{projects.filter(p=>p.status==='active').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Priority<select value={priority} onChange={e=>setPriority(e.target.value as TaskPriority)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
          <label>Estimate<select value={estimatedMinutes} onChange={e=>setEstimatedMinutes(e.target.value)}><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="50">50 minutes</option><option value="60">1 hour</option><option value="90">90 minutes</option><option value="120">2 hours</option></select></label>
          <label>Due date<input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>
          <label className="p0-wide">Description<textarea rows={2} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Optional details or next step" maxLength={2000}/></label>
          <div className="p0-wide" style={{display:'flex',alignItems:'center',gap:'8px'}}>
            <input type="checkbox" id="makePrimaryCheckbox" checked={makeNewTaskPrimary} onChange={e=>setMakeNewTaskPrimary(e.target.checked)}/>
            <label htmlFor="makePrimaryCheckbox" style={{margin:0,fontSize:'13px',cursor:'pointer'}}>Make this task today's primary outcome</label>
          </div>
          <button className="button button-dark" disabled={busy||!title.trim()}><Plus size={15}/> Create & Add to plan</button>
        </form>
      </section>

      {/* Add from Library Picker */}
      <section className="panel p0-panel">
        <div className="p0-panel-head">
          <div>
            <div className="eyebrow">TASK LIBRARY PICKER</div>
            <h3>Add existing tasks to today's plan</h3>
          </div>
          <span className="p0-count">{tasks.filter(t => !selectedIds.includes(t.id) && !t.isArchived && t.status !== 'completed').length} available</span>
        </div>
        <div style={{display:'flex',flexDirection:'column',gap:'8px',marginTop:'8px'}}>
          {tasks.filter(t => !selectedIds.includes(t.id) && !t.isArchived && t.status !== 'completed').slice(0, 10).map(task => (
            <div key={task.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'8px 12px',background:'var(--card-bg,#f8fafc)',borderRadius:'6px'}}>
              <div>
                <strong style={{fontSize:'13px'}}>{task.title}</strong>
                <div style={{fontSize:'11px',color:'var(--text-muted,#64748b)'}}>
                  {projects.find(p=>p.id===task.projectId)?.name ?? 'Personal'} · {task.priority ?? 'medium'} priority · {fmtMinutes(task.estimatedMinutes)}
                </div>
              </div>
              <button className="button button-light" style={{padding:'3px 10px',fontSize:'12px'}} onClick={()=>addLibraryTaskToPlan(task.id)} disabled={selectedIds.length >= 30}>
                <Plus size={13}/> Add to today
              </button>
            </div>
          ))}
          {!tasks.filter(t => !selectedIds.includes(t.id) && !t.isArchived && t.status !== 'completed').length && (
            <p className="small-muted">All active tasks from your library are already on today's board.</p>
          )}
        </div>
      </section>
    </>}
    {tab === 'tasks' && <>
      <section className="panel p0-panel">
        <div className="p0-panel-head">
          <div><div className="eyebrow">TASK LIBRARY</div><h3>All your tasks</h3></div>
          <div className="p0-header-actions">
            <button className={`button ${!showArchived ? 'button-dark' : 'button-light'}`} onClick={() => setShowArchived(false)}>Active tasks</button>
            <button className={`button ${showArchived ? 'button-dark' : 'button-light'}`} onClick={() => setShowArchived(true)}>Archived tasks</button>
            <span className="p0-count">{tasks.length} tasks</span>
          </div>
        </div>

        {/* Filters and search toolbar */}
        <div className="p0-filter-toolbar" style={{display:'flex',gap:'8px',flexWrap:'wrap',padding:'12px 0',borderBottom:'1px solid var(--border-color,#e2e8f0)',marginBottom:'12px'}}>
          <div style={{display:'flex',alignItems:'center',gap:'4px',flex:'1 1 200px'}}>
            <Search size={14} style={{color:'var(--text-muted,#64748b)'}}/>
            <input type="text" value={taskSearch} onChange={e=>setTaskSearch(e.target.value)} placeholder="Search title or description…" style={{width:'100%',padding:'6px 10px',fontSize:'13px'}} maxLength={100}/>
          </div>
          <select aria-label="Filter by project" value={filterProject} onChange={e=>setFilterProject(e.target.value)} style={{padding:'6px 10px',fontSize:'13px'}}>
            <option value="all">All projects</option>
            <option value="unassigned">Personal / Unassigned</option>
            {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select aria-label="Filter by status" value={filterStatus} onChange={e=>setFilterStatus(e.target.value)} style={{padding:'6px 10px',fontSize:'13px'}}>
            <option value="all">All statuses</option>
            <option value="todo">To do</option>
            <option value="in_progress">In progress</option>
            <option value="blocked">Blocked</option>
            <option value="deferred">Deferred</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select aria-label="Filter by priority" value={filterPriority} onChange={e=>setFilterPriority(e.target.value)} style={{padding:'6px 10px',fontSize:'13px'}}>
            <option value="all">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select aria-label="Filter by due date" value={filterDueDate} onChange={e=>setFilterDueDate(e.target.value)} style={{padding:'6px 10px',fontSize:'13px'}}>
            <option value="all">All dates</option>
            <option value="today">Due today</option>
            <option value="overdue">Overdue</option>
            <option value="upcoming">Upcoming</option>
            <option value="has_date">Has date</option>
            <option value="no_date">No due date</option>
          </select>
          <select aria-label="Sort tasks by" value={sortBy} onChange={e=>setSortBy(e.target.value as never)} style={{padding:'6px 10px',fontSize:'13px'}}>
            <option value="manual">Manual sort</option>
            <option value="priority">Priority</option>
            <option value="due_date">Due date</option>
            <option value="updated">Recently updated</option>
            <option value="created">Recently created</option>
          </select>
        </div>

        {tasks.filter(task=>!task.parentTaskId).map(task=><div className="p0-task-group" key={task.id}>
          <div className="p0-task-row">
            <div className="p0-task-main">
              <strong>{task.title}</strong>
              <span>
                {projects.find(p=>p.id===task.projectId)?.name ?? 'Personal'} · {task.priority ?? 'medium'} priority · {fmtMinutes(task.estimatedMinutes)}
                {task.dueAt ? ` · Due ${new Date(task.dueAt).toLocaleDateString()}` : ''}
                {task.isArchived ? ' · [Archived]' : ''}
              </span>
              {task.description && <p style={{margin:'4px 0 0',fontSize:'12px',color:'var(--text-muted,#64748b)'}}>{task.description}</p>}
            </div>
            <select aria-label={`Status for ${task.title}`} value={task.status??'todo'} onChange={e=>void perform(()=>window.cys.updateTask({id:task.id,status:e.target.value as TaskStatus}))}>
              <option value="todo">To do</option>
              <option value="in_progress">In progress</option>
              <option value="blocked">Blocked</option>
              <option value="deferred">Deferred</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            {(task.status === 'completed' || task.status === 'cancelled') && (
              <button className="icon-button" title="Reopen task" onClick={()=>void perform(()=>window.cys.reopenTask(task.id))}><RotateCcw size={15}/></button>
            )}
            {task.isArchived ? (
              <button className="icon-button" title="Restore task" onClick={()=>void perform(()=>window.cys.restoreTask(task.id))}><ArchiveRestore size={15}/></button>
            ) : (
              <button className="icon-button" title="Archive task" onClick={()=>void perform(()=>window.cys.archiveTask(task.id))}><Archive size={15}/></button>
            )}
            <button className="icon-button" title="Activity history" onClick={()=>void viewHistory(task)}><History size={15}/></button>
            <button className="icon-button" title="Edit task" onClick={()=>setEditingTask(task)}><Save size={15}/></button>
            <button className="icon-button" title="Delete task" onClick={()=>{ if (window.confirm(`Delete task "${task.title}"? Focus session records will be safely preserved.`)) void perform(()=>window.cys.deleteTask(task.id)); }}><Trash2 size={15}/></button>
            {!task.isArchived && <button className="button button-light" onClick={()=>setSubtaskFor(subtaskFor===task.id?null:task.id)}>+ Subtask</button>}
          </div>

          {editingTask?.id===task.id && <TaskEditor task={editingTask} projects={projects} onCancel={()=>setEditingTask(null)} onSave={async input=>{await window.cys.updateTask(input);await refresh();setEditingTask(null);}}/>}
          
          {tasks.filter(child=>child.parentTaskId===task.id).map(child=><div className="p0-subtask-row" key={child.id}>
            <div className="p0-task-main">
              <strong>{child.title}</strong>
              <span>Subtask · {child.priority ?? 'medium'} priority · {fmtMinutes(child.estimatedMinutes)}{child.isArchived ? ' · [Archived]' : ''}</span>
            </div>
            <select aria-label={`Status for ${child.title}`} value={child.status??'todo'} onChange={e=>void perform(()=>window.cys.updateTask({id:child.id,status:e.target.value as TaskStatus}))}>
              <option value="todo">To do</option>
              <option value="in_progress">In progress</option>
              <option value="blocked">Blocked</option>
              <option value="deferred">Deferred</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            {(child.status === 'completed' || child.status === 'cancelled') && (
              <button className="icon-button" title="Reopen subtask" onClick={()=>void perform(()=>window.cys.reopenTask(child.id))}><RotateCcw size={14}/></button>
            )}
            {child.isArchived ? (
              <button className="icon-button" title="Restore subtask" onClick={()=>void perform(()=>window.cys.restoreTask(child.id))}><ArchiveRestore size={14}/></button>
            ) : (
              <button className="icon-button" title="Archive subtask" onClick={()=>void perform(()=>window.cys.archiveTask(child.id))}><Archive size={14}/></button>
            )}
            <button className="icon-button" title="Subtask history" onClick={()=>void viewHistory(child)}><History size={14}/></button>
            <button className="icon-button" title="Edit subtask" onClick={()=>setEditingTask(child)}><Save size={14}/></button>
            <button className="icon-button" title="Delete subtask" onClick={()=>{ if (window.confirm(`Delete subtask "${child.title}"?`)) void perform(()=>window.cys.deleteTask(child.id)); }}><Trash2 size={15}/></button>
          </div>)}

          {editingTask?.parentTaskId===task.id && <TaskEditor task={editingTask} projects={projects} onCancel={()=>setEditingTask(null)} onSave={async input=>{await window.cys.updateTask(input);await refresh();setEditingTask(null);}}/>}
          {subtaskFor===task.id&&<form className="p0-subtask-form" onSubmit={e=>{e.preventDefault();createSubtask(task);}}><input autoFocus value={subtaskTitle} onChange={e=>setSubtaskTitle(e.target.value)} placeholder={`Add a step under ${task.title}`} maxLength={160}/><button className="button button-dark" disabled={busy||!subtaskTitle.trim()}><Plus size={14}/> Add</button></form>}
        </div>)}

        {tasks.filter(task=>task.parentTaskId && !tasks.some(parent=>parent.id===task.parentTaskId)).map(task=><div className="p0-task-row" key={task.id}>
          <div className="p0-task-main">
            <strong>{task.title}</strong>
            <span>Subtask whose parent is no longer available</span>
          </div>
          <select value={task.status??'todo'} onChange={e=>void perform(()=>window.cys.updateTask({id:task.id,status:e.target.value as TaskStatus}))}>
            <option value="todo">To do</option>
            <option value="in_progress">In progress</option>
            <option value="blocked">Blocked</option>
            <option value="deferred">Deferred</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <button className="icon-button" title="Delete orphaned subtask" onClick={()=>void perform(()=>window.cys.deleteTask(task.id))}><Trash2 size={15}/></button>
        </div>)}

        {!tasks.length && (
          <div className="empty-state" style={{ margin: '20px 0' }}>
            <div><CheckCircle2 size={22} /></div>
            <strong>{showArchived ? 'No archived tasks found' : 'Your task library is empty'}</strong>
            <p>
              {showArchived
                ? 'Tasks you archive will remain preserved here.'
                : 'Capture small, actionable steps. Add a task on the Daily Missions tab to build your library.'}
            </p>
          </div>
        )}
      </section>

      {/* Task Activity / History Drawer */}
      <AccessibleModal
        isOpen={Boolean(historyTask)}
        onClose={() => setHistoryTask(null)}
        title={historyTask ? `Activity History: ${historyTask.title}` : 'Activity History'}
        maxWidth="540px"
      >
        {!historyItems.length && <p className="small-muted">No activity history recorded for this task yet.</p>}
        <div style={{display:'flex',flexDirection:'column',gap:'8px'}}>
          {historyItems.map(item => <div key={item.id} style={{padding:'8px 12px',background:'var(--card-bg,#f8fafc)',borderRadius:'6px',fontSize:'13px',borderLeft:'3px solid var(--accent,#D6A84B)'}}>
            <div style={{display:'flex',justifyContent:'space-between',color:'var(--text-muted,#64748b)',fontSize:'11px',marginBottom:'2px'}}>
              <span style={{textTransform:'uppercase',fontWeight:600}}>{item.changeType}</span>
              <span>{new Date(item.createdAt).toLocaleString()}</span>
            </div>
            <div style={{fontWeight:500}}>{item.description}</div>
            {(item.oldValue || item.newValue) && <div style={{fontSize:'12px',color:'var(--text-muted,#64748b)',marginTop:'2px'}}>
              {item.oldValue ? `From: ${item.oldValue}` : ''} {item.newValue ? `→ To: ${item.newValue}` : ''}
            </div>}
          </div>)}
        </div>
        <div style={{marginTop:'16px',textAlign:'right'}}>
          <button className="button button-light" onClick={()=>setHistoryTask(null)}>Close</button>
        </div>
      </AccessibleModal>
    </>}

    {tab === 'projects' && <>
      <section className="panel p0-panel"><div className="eyebrow">PROJECT ORGANIZER</div><h3>Create a project</h3><form className="p0-form-grid" onSubmit={e=>{e.preventDefault();if(projectName.trim())void perform(async()=>{await window.cys.createProject({name:projectName.trim(),description:projectDescription.trim()});setProjectName('');setProjectDescription('');});}}><label>Project name<input value={projectName} onChange={e=>setProjectName(e.target.value)} placeholder="e.g. Biolio" maxLength={120}/></label><label>What is this project about?<input value={projectDescription} onChange={e=>setProjectDescription(e.target.value)} placeholder="A short description" maxLength={500}/></label><button className="button button-dark" disabled={busy||!projectName.trim()}><Plus size={15}/> Create project</button></form></section>
      <section className="panel p0-panel">
        <div className="p0-panel-head">
          <div className="eyebrow">YOUR PROJECTS</div>
          <span className="p0-count">{projects.length} projects</span>
        </div>
        {projects.length === 0 ? (
          <div className="empty-state" style={{ margin: '16px 0' }}>
            <div><FolderKanban size={22} /></div>
            <strong>No projects created yet</strong>
            <p>Projects help you group tasks by client, subject, or domain (e.g. "Work", "Studies", "Side Project"). Create your first project using the form above.</p>
          </div>
        ) : (
          projects.map(project=><React.Fragment key={project.id}>
          <div className="p0-project-row" key={project.id}>
            <div className="project-dot" style={{background:project.color}}/>
            <div className="p0-task-main">
              <strong>{project.name} {project.status === 'archived' ? ' (Archived)' : ''}</strong>
              <span>{project.description || 'No description'} · {project.completedTaskCount ?? 0}/{project.taskCount ?? 0} tasks completed</span>
            </div>
            <button className="icon-button" title="Edit project" onClick={()=>setEditingProject(project)}><Save size={15}/></button>
            {project.status === 'archived' ? (
              <button className="button button-light" title="Restore project" onClick={()=>void perform(()=>window.cys.restoreProject(project.id))}><ArchiveRestore size={14}/> Restore</button>
            ) : (
              <button className="button button-light" title="Archive project" onClick={()=>void perform(()=>window.cys.archiveProject(project.id))}><Archive size={14}/> Archive</button>
            )}
            <select aria-label={`Status for project ${project.name}`} value={project.status} onChange={e=>void perform(()=>window.cys.updateProject({id:project.id,status:e.target.value as ProjectRecord['status']}))}>
              <option value="active">Active</option>
              <option value="on_hold">On hold</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
            <button className="icon-button" title="Delete project" onClick={()=>handleDeleteProjectClick(project)}><Trash2 size={15}/></button>
          </div>
          {editingProject?.id===project.id && <ProjectEditor project={editingProject} onCancel={()=>setEditingProject(null)} onSave={async input=>{await window.cys.updateProject(input);await refresh();setEditingProject(null);}}/>}
        </React.Fragment>)
        )}
      </section>

      {/* Project Safe Deletion / Reassignment Modal */}
      <AccessibleModal
        isOpen={Boolean(deletingProject)}
        onClose={() => setDeletingProject(null)}
        title="Cannot delete project directly"
        maxWidth="480px"
      >
        {deletingProject && (
          <div>
            <p style={{fontSize:'13px',lineHeight:'1.5',margin:'0 0 16px'}}>
              <strong>"{deletingProject.name}"</strong> currently has <strong>{deletingProject.taskCount}</strong> task(s). To protect your tasks and work history, projects containing tasks cannot be deleted until tasks are reassigned or the project is archived.
            </p>
            <div style={{background:'var(--card-bg,#f8fafc)',padding:'12px',borderRadius:'6px',marginBottom:'16px'}}>
              <div style={{fontWeight:600,fontSize:'12px',marginBottom:'6px'}}>OPTION 1: Archive Project (Recommended)</div>
              <p style={{fontSize:'12px',margin:'0 0 8px',color:'var(--text-muted,#64748b)'}}>Archiving keeps all existing tasks and history safe, but removes the project from active selectors.</p>
              <button className="button button-light" onClick={()=>{ void perform(()=>window.cys.archiveProject(deletingProject.id)); setDeletingProject(null); }}><Archive size={14}/> Archive project instead</button>
            </div>
            <div style={{background:'var(--card-bg,#f8fafc)',padding:'12px',borderRadius:'6px',marginBottom:'16px'}}>
              <div style={{fontWeight:600,fontSize:'12px',marginBottom:'6px'}}>OPTION 2: Reassign Tasks & Delete</div>
              <label style={{display:'block',fontSize:'12px',marginBottom:'6px'}}>Reassign tasks to:
                <select value={reassignTargetId} onChange={e=>setReassignTargetId(e.target.value)} style={{display:'block',width:'100%',marginTop:'4px',padding:'6px'}}>
                  <option value="">Personal / No project</option>
                  {projects.filter(p=>p.id!==deletingProject.id && p.status!=='archived').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <button className="button button-dark" onClick={handleConfirmReassignDelete}><Trash2 size={14}/> Reassign and delete project</button>
            </div>
            <div style={{textAlign:'right'}}>
              <button className="button button-light" onClick={()=>setDeletingProject(null)}>Cancel</button>
            </div>
          </div>
        )}
      </AccessibleModal>
    </>}
    <div className="p0-note"><ShieldCheck size={16}/> Missions and project records are stored locally. Activity tracking is separate and remains off until you enable it.</div>
  </div>;
}

function dateInputValue(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function TaskEditor({ task, projects, onCancel, onSave }: { task: TaskRecord; projects: ProjectRecord[]; onCancel: () => void; onSave: (input: UpdateTaskInput) => Promise<void> }) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? '');
  const [projectId, setProjectId] = useState(task.projectId ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task.priority ?? 'medium');
  const [status, setStatus] = useState<TaskStatus>(task.status ?? 'todo');
  const [estimated, setEstimated] = useState(task.estimatedMinutes ? String(task.estimatedMinutes) : '');
  const [dueDate, setDueDate] = useState(dateInputValue(task.dueAt));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (!title.trim()) return;
    setSaving(true); setError('');
    try { await onSave({ id: task.id, title: title.trim(), description, projectId: projectId || null, priority, status, estimatedMinutes: estimated ? Number(estimated) : null, dueAt: dueDate ? new Date(`${dueDate}T23:59:00`).toISOString() : null }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save task.'); }
    finally { setSaving(false); }
  };
  return <form className="p0-inline-editor" onSubmit={event => void submit(event)}><div className="eyebrow">EDIT TASK</div><label>Title<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={160}/></label><label>Description<textarea rows={2} value={description} onChange={e=>setDescription(e.target.value)} maxLength={2000}/></label><div className="p0-form-grid"><label>Project<select value={projectId} onChange={e=>setProjectId(e.target.value)}><option value="">Personal / no project</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</select></label><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value as TaskPriority)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label>Status<select value={status} onChange={e=>setStatus(e.target.value as TaskStatus)}><option value="todo">To do</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="deferred">Deferred</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label><label>Estimate (minutes)<input type="number" min={1} max={10080} value={estimated} onChange={e=>setEstimated(e.target.value)}/></label><label>Due date<input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label></div>{error&&<div className="error-banner">{error}</div>}<div className="p0-actions"><button type="button" className="button button-light" onClick={onCancel}>Cancel</button><button className="button button-dark" disabled={saving||!title.trim()}>{saving?'Saving…':'Save task'}</button></div></form>;
}

function ProjectEditor({ project, onCancel, onSave }: { project: ProjectRecord; onCancel: () => void; onSave: (input: UpdateProjectInput) => Promise<void> }) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [color, setColor] = useState(project.color);
  const [status, setStatus] = useState<ProjectRecord['status']>(project.status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (!name.trim()) return;
    setSaving(true); setError('');
    try { await onSave({ id: project.id, name: name.trim(), description, color, status }); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save project.'); }
    finally { setSaving(false); }
  };
  return <form className="p0-inline-editor" onSubmit={event=>void submit(event)}><div className="eyebrow">EDIT PROJECT</div><label>Name<input value={name} onChange={e=>setName(e.target.value)} maxLength={120}/></label><label>Description<textarea rows={2} value={description} onChange={e=>setDescription(e.target.value)} maxLength={2000}/></label><div className="p0-form-grid"><label>Project color<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label><label>Status<select value={status} onChange={e=>setStatus(e.target.value as ProjectRecord['status'])}><option value="active">Active</option><option value="on_hold">On hold</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label></div>{error&&<div className="error-banner">{error}</div>}<div className="p0-actions"><button type="button" className="button button-light" onClick={onCancel}>Cancel</button><button className="button button-dark" disabled={saving||!name.trim()}>{saving?'Saving…':'Save project'}</button></div></form>;
}

export { default as OnboardingPage } from './OnboardingPage.js';
export type { OnboardingCompletionOptions } from './OnboardingPage.js';

export function ProfilePage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [subTab, setSubTab] = useState<'profile' | 'adaptation'>('profile');
  const [moods, setMoods] = useState<MoodCheckin[]>([]);
  const [mood, setMood] = useState<MoodValue>('calm');
  const [energy, setEnergy] = useState(3);
  const [motivation, setMotivation] = useState(3);
  const [supportStyle, setSupportStyle] = useState<CommunicationStyle>('supportive');
  const [note, setNote] = useState('');
  const [linkToTodayPlan, setLinkToTodayPlan] = useState(false);
  const [editingMood, setEditingMood] = useState<MoodCheckin | null>(null);
  const [savedMessage, setSavedMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    void Promise.all([window.cys.getProfile(), window.cys.getMoodHistory(7)])
      .then(([p, m]) => {
        setProfile(p);
        setMoods(m);
        setSupportStyle(p.communicationStyle);
      })
      .catch(e => setError(e instanceof Error ? e.message : 'Could not load profile.'));
  }, []);

  const update = <K extends keyof UserProfile>(key: K, value: UserProfile[K]) =>
    setProfile(current => (current ? { ...current, [key]: value } : current));

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!profile) return;
    setBusy(true);
    setError('');
    setSavedMessage('');
    try {
      const next = await window.cys.saveProfile(profile);
      setProfile(next);
      setSavedMessage('Your profile and working preferences are saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setError('');
    setSavedMessage('');
    try {
      const next = await window.cys.resetProfile();
      setProfile(next);
      setConfirmReset(false);
      setSavedMessage('Profile and schedule preferences have been reset to default values.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reset profile.');
    } finally {
      setBusy(false);
    }
  };

  const saveMood = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSavedMessage('');
    try {
      const dailyPlanDate = linkToTodayPlan ? localDate() : null;
      if (editingMood) {
        const updated = await window.cys.updateMoodCheckin({
          id: editingMood.id,
          mood,
          energy,
          motivation,
          supportStyle,
          note,
          dailyPlanDate
        });
        setMoods(current => current.map(m => m.id === updated.id ? updated : m));
        setEditingMood(null);
        setSavedMessage('Check-in updated.');
      } else {
        const value = await window.cys.createMoodCheckin({
          mood,
          energy,
          motivation,
          supportStyle,
          note,
          dailyPlanDate
        });
        setMoods(current => [value, ...current].slice(0, 14));
        setSavedMessage('Thanks for checking in. Scout will follow your preferences.');
      }
      setNote('');
      setLinkToTodayPlan(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save check-in.');
    } finally {
      setBusy(false);
    }
  };

  const deleteMood = async (id: string) => {
    if (!window.confirm('Delete this check-in entry?')) return;
    setBusy(true);
    setError('');
    try {
      await window.cys.deleteMoodCheckin(id);
      setMoods(current => current.filter(m => m.id !== id));
      if (editingMood?.id === id) setEditingMood(null);
      setSavedMessage('Check-in deleted.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete check-in.');
    } finally {
      setBusy(false);
    }
  };

  const startEditMood = (item: MoodCheckin) => {
    setEditingMood(item);
    setMood(item.mood);
    setEnergy(item.energy);
    setMotivation(item.motivation);
    setSupportStyle((item.supportStyle as CommunicationStyle) || 'supportive');
    setNote(item.note);
    setLinkToTodayPlan(Boolean(item.dailyPlanDate));
  };

  const scheduleStatus = useMemo(() => {
    if (!profile) return null;
    const now = new Date();
    try {
      const parts = getZonedTimeParts(now, profile.timezone);
      const inWork = isWithinWorkHours(now, profile.workingDays, profile.workStartTime, profile.workEndTime, profile.timezone);
      const inQuiet = isWithinQuietHours(now, profile.quietStartTime, profile.quietEndTime, profile.timezone);
      const inBreak = isWithinBreakWindow(now, profile.breakStartTime, profile.breakEndTime, profile.timezone);
      return {
        localTime: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
        inWork,
        inQuiet,
        inBreak
      };
    } catch {
      return null;
    }
  }, [profile]);

  if (!profile) return <div className="page-content"><div className="panel report-loading">Loading your profile…</div></div>;

  return (
    <div className="page-content p0-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">YOUR SPACE, YOUR PREFERENCES</div>
          <h1>Let Scout get to know your routine.</h1>
          <p>Configure your work habits and boundaries. No invasive personal or health questions—only what Scout needs to support you.</p>
        </div>
        <div className="p0-heading-art">
          <img src="./assets/scout-happy.jpg" onError={e => { (e.currentTarget as HTMLImageElement).src = './assets/scout-happy.jpg'; }} alt="Scout" />
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {savedMessage && <div className="success-banner"><CheckCircle2 size={16} />{savedMessage}</div>}

      {/* Sub-navigation: Profile vs Adaptation Centre */}
      <div className="p1-filter-row" style={{ margin: '0 0 16px' }}>
        <button
          type="button"
          className={`p1-day-btn ${subTab === 'profile' ? 'selected' : ''}`}
          onClick={() => setSubTab('profile')}
        >
          👤 Profile & Check-in
        </button>
        <button
          type="button"
          className={`p1-day-btn ${subTab === 'adaptation' ? 'selected' : ''}`}
          onClick={() => setSubTab('adaptation')}
        >
          🔍 Profile & Adaptation Centre (P1.8)
        </button>
      </div>

      {subTab === 'adaptation' ? (
        <AdaptationCentre onNavigateToProfile={() => setSubTab('profile')} />
      ) : (
        <>
          {/* Real-time Schedule Preview */}
      {scheduleStatus && (
        <section className="panel p0-panel">
          <div className="p0-panel-head">
            <div>
              <div className="eyebrow">LIVE PREVIEW · SCHEDULE & BOUNDARIES</div>
              <h3>Current time & active windows</h3>
            </div>
            <span className="p0-count">{scheduleStatus.localTime} ({profile.timezone})</span>
          </div>
          <div className="p2-summary-grid">
            <div className="p2-summary">
              <span>Working Hours</span>
              <strong>{scheduleStatus.inWork ? 'ACTIVE' : 'OFF HOURS'}</strong>
              <small>{profile.workStartTime} – {profile.workEndTime}</small>
            </div>
            <div className="p2-summary">
              <span>Quiet Hours</span>
              <strong>{scheduleStatus.inQuiet ? 'AUTHORITATIVE / QUIET' : 'NORMAL'}</strong>
              <small>{scheduleStatus.inQuiet ? 'Unprompted Scout alerts paused' : `${profile.quietStartTime} – ${profile.quietEndTime}`}</small>
            </div>
            <div className="p2-summary">
              <span>Break Window</span>
              <strong>{scheduleStatus.inBreak ? 'IN BREAK WINDOW' : 'SCHEDULED'}</strong>
              <small>{profile.breakStartTime} – {profile.breakEndTime}</small>
            </div>
            <div className="p2-summary">
              <span>Sprint Rhythm</span>
              <strong>{profile.defaultFocusMinutes}m / {profile.defaultBreakMinutes}m</strong>
              <small>{profile.preferredRhythm.toUpperCase()}</small>
            </div>
          </div>
          <p className="small-muted">
            Quiet hours strictly suppress automated distraction nudges and non-critical alerts. They never prevent you from manually opening Scout or starting work.
          </p>
        </section>
      )}

      <form onSubmit={saveProfile} className="panel p0-panel">
        <div className="eyebrow">PERSONAL PROFILE</div>
        <h3>About you</h3>
        <div className="p0-form-grid">
          <label>
            What should Scout call you?
            <input value={profile.preferredName} onChange={e => update('preferredName', e.target.value)} maxLength={60} />
          </label>
          <label>
            Audience / Work style
            <select value={profile.userType} onChange={e => update('userType', e.target.value as UserProfile['userType'])}>
              <option value="developer">Developer / programmer</option>
              <option value="student">Student</option>
              <option value="freelancer">Freelancer</option>
              <option value="writer-designer">Writer / designer</option>
              <option value="remote-worker">Remote worker</option>
              <option value="custom">Custom / other</option>
            </select>
          </label>
          <label>
            Current personal goal
            <input value={profile.currentGoal} onChange={e => update('currentGoal', e.target.value)} placeholder="e.g. Complete my portfolio project" maxLength={240} />
          </label>
          <label>
            Short-term objective (optional)
            <input value={profile.shortTermObjective} onChange={e => update('shortTermObjective', e.target.value)} placeholder="e.g. Finish sprint backlog" maxLength={240} />
          </label>
        </div>

        <div className="eyebrow p0-subhead">WORKING SCHEDULE</div>
        <div className="p0-form-grid">
          <label>
            Work starts
            <input type="time" value={profile.workStartTime} onChange={e => update('workStartTime', e.target.value)} />
          </label>
          <label>
            Work ends
            <input type="time" value={profile.workEndTime} onChange={e => update('workEndTime', e.target.value)} />
          </label>
          <label>
            Break starts
            <input type="time" value={profile.breakStartTime} onChange={e => update('breakStartTime', e.target.value)} />
          </label>
          <label>
            Break ends
            <input type="time" value={profile.breakEndTime} onChange={e => update('breakEndTime', e.target.value)} />
          </label>
          <label>
            Quiet hours start
            <input type="time" value={profile.quietStartTime} onChange={e => update('quietStartTime', e.target.value)} />
          </label>
          <label>
            Quiet hours end (overnight supported)
            <input type="time" value={profile.quietEndTime} onChange={e => update('quietEndTime', e.target.value)} />
          </label>
          <label className="p0-wide">
            Time zone (IANA)
            <input value={profile.timezone} onChange={e => update('timezone', e.target.value)} placeholder="e.g. America/New_York or Asia/Kolkata" maxLength={80} />
          </label>
        </div>

        <div className="eyebrow p0-subhead">WORKING DAYS</div>
        <div className="weekday-picker">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
            <label key={day} className={profile.workingDays.includes(index) ? 'selected' : ''}>
              <input
                type="checkbox"
                checked={profile.workingDays.includes(index)}
                onChange={e =>
                  update(
                    'workingDays',
                    e.target.checked
                      ? [...profile.workingDays, index].sort()
                      : profile.workingDays.filter(d => d !== index)
                  )
                }
              />
              {day}
            </label>
          ))}
        </div>

        <div className="eyebrow p0-subhead">FOCUS & BREAK RHYTHM</div>
        <div className="p0-form-grid">
          <label>
            Default focus duration
            <select value={profile.defaultFocusMinutes} onChange={e => update('defaultFocusMinutes', Number(e.target.value))}>
              <option value={15}>15 minutes (micro)</option>
              <option value={25}>25 minutes (pomodoro)</option>
              <option value={45}>45 minutes</option>
              <option value={50}>50 minutes (standard sprint)</option>
              <option value={60}>60 minutes</option>
              <option value={90}>90 minutes (ultradian)</option>
            </select>
          </label>
          <label>
            Default break duration
            <select value={profile.defaultBreakMinutes} onChange={e => update('defaultBreakMinutes', Number(e.target.value))}>
              <option value={5}>5 minutes (short)</option>
              <option value={10}>10 minutes</option>
              <option value={15}>15 minutes (long)</option>
              <option value={20}>20 minutes</option>
            </select>
          </label>
          <label>
            Preferred work rhythm
            <select value={profile.preferredRhythm} onChange={e => update('preferredRhythm', e.target.value as UserProfile['preferredRhythm'])}>
              <option value="pomodoro">Pomodoro (25m / 5m)</option>
              <option value="ultradian">Ultradian (90m / 20m)</option>
              <option value="flow">Flow / Deep Work (50m / 10m)</option>
              <option value="custom">Custom pacing</option>
            </select>
          </label>
        </div>

        <div className="eyebrow p0-subhead">SCOUT'S COMMUNICATION</div>
        <div className="p0-form-grid">
          <label>
            Preferred style
            <select
              value={profile.communicationStyle}
              onChange={e => {
                update('communicationStyle', e.target.value as CommunicationStyle);
                setSupportStyle(e.target.value as CommunicationStyle);
              }}
            >
              <option value="supportive">Supportive and gentle</option>
              <option value="concise">Concise and direct</option>
              <option value="playful">Playful and energetic</option>
              <option value="quiet">Mostly quiet</option>
            </select>
          </label>
          <label>
            Interaction frequency
            <select
              value={profile.interactionFrequency}
              onChange={e => update('interactionFrequency', e.target.value as InteractionFrequency)}
            >
              <option value="minimal">Minimal — only important moments</option>
              <option value="balanced">Balanced</option>
              <option value="frequent">Frequent — more check-ins</option>
            </select>
          </label>
        </div>

        <div className="p0-actions">
          <button className="button button-dark" disabled={busy}>
            <Save size={15} /> Save profile
          </button>
          {confirmReset ? (
            <div className="confirm-actions">
              <button type="button" className="button button-danger" onClick={() => void handleReset()} disabled={busy}>
                Confirm Reset Defaults
              </button>
              <button type="button" className="button button-light" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className="button button-light" onClick={() => setConfirmReset(true)} disabled={busy}>
              <RotateCcw size={15} /> Reset to defaults
            </button>
          )}
        </div>
      </form>

      <form onSubmit={saveMood} className="panel p0-panel">
        <div className="eyebrow">A QUICK CHECK-IN</div>
        <h3>{editingMood ? 'Edit check-in entry' : 'How are you feeling right now?'}</h3>
        <p className="small-muted">
          These check-ins are strictly self-reported and never inferred from computer activity or keystrokes. Scout does not diagnose or offer medical or psychological conclusions. You can edit or delete entries anytime.
        </p>
        <div className="p0-form-grid">
          <label>
            Current mood (neutral language)
            <select value={mood} onChange={e => setMood(e.target.value as MoodValue)}>
              <option value="calm">Calm</option>
              <option value="steady">Steady</option>
              <option value="focused">Focused</option>
              <option value="neutral">Neutral / Balanced</option>
              <option value="motivated">Motivated</option>
              <option value="tired">Tired / Low energy</option>
              <option value="distracted">Distracted</option>
              <option value="restless">Restless</option>
              <option value="overwhelmed">Overwhelmed</option>
              <option value="frustrated">Frustrated</option>
              <option value="unmotivated">Low motivation</option>
            </select>
          </label>
          <label>
            Preferred support style
            <select value={supportStyle} onChange={e => setSupportStyle(e.target.value as CommunicationStyle)}>
              <option value="encouragement">Warm encouragement</option>
              <option value="quiet">Quiet companion (minimal chatter)</option>
              <option value="practical_next_step">Practical next step</option>
              <option value="break_reminder">Gentle break reminder</option>
              <option value="supportive">Supportive & gentle</option>
              <option value="concise">Concise & direct</option>
            </select>
          </label>
          <label>
            Energy level (clearly labelled scale)
            <select value={energy} onChange={e => setEnergy(Number(e.target.value))}>
              <option value={1}>1 — Very low (drained)</option>
              <option value={2}>2 — Low (sluggish)</option>
              <option value={3}>3 — Moderate (steady)</option>
              <option value={4}>4 — High (alert & energetic)</option>
              <option value={5}>5 — Very high (fully charged)</option>
            </select>
          </label>
          <label>
            Motivation level (clearly labelled scale)
            <select value={motivation} onChange={e => setMotivation(Number(e.target.value))}>
              <option value={1}>1 — Very low (struggling to start)</option>
              <option value={2}>2 — Low (hesitant)</option>
              <option value={3}>3 — Moderate (ready enough)</option>
              <option value={4}>4 — High (driven)</option>
              <option value={5}>5 — Very high (excited to dive in)</option>
            </select>
          </label>
          <label className="p0-wide">
            Optional note
            <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={1000} placeholder="Anything you want Scout to know?" />
          </label>
          <label className="p0-wide" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={linkToTodayPlan}
              onChange={e => setLinkToTodayPlan(e.target.checked)}
              style={{ width: 'auto' }}
            />
            <span>Link to today's daily plan ({localDate()})</span>
          </label>
        </div>
        <div className="p0-actions">
          {editingMood ? (
            <>
              <button type="submit" className="button button-dark" disabled={busy}>
                <Save size={15} /> Update check-in
              </button>
              <button type="button" className="button button-light" onClick={() => { setEditingMood(null); setNote(''); setLinkToTodayPlan(false); }} disabled={busy}>
                Cancel
              </button>
            </>
          ) : (
            <button type="submit" className="button button-dark" disabled={busy}>
              <HeartIcon /> Save check-in
            </button>
          )}
        </div>
        {moods.length > 0 && (
          <div className="mood-history">
            <div className="eyebrow">RECENT CHECK-INS ({moods.length})</div>
            {moods.map(item => (
              <div className="p0-task-row" key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="p0-task-main">
                  <strong>{item.mood.replaceAll('_', ' ')}</strong>
                  <span>
                    Energy {item.energy}/5 · Motivation {item.motivation}/5 · Style: {item.supportStyle.replaceAll('_', ' ')}
                    {item.dailyPlanDate ? ` · Plan: ${item.dailyPlanDate}` : ''}
                    {item.note ? ` · "${item.note}"` : ''}
                    {' · '}{new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <button type="button" className="icon-button" title="Edit check-in" onClick={() => startEditMood(item)}>
                    <Save size={14} />
                  </button>
                  <button type="button" className="icon-button" title="Delete check-in" onClick={() => void deleteMood(item.id)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </form>

      <div className="p0-note">
        <ShieldCheck size={16} /> Your profile and check-ins stay in the local SQLite database. They are not sent to a model or an external service.
      </div>
      </>
      )}
    </div>
  );
}

export function ScoutPage({ onNavigate }: { onNavigate: (page: 'missions' | 'workspaces' | 'focus' | 'overview') => void }) {
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [flow,setFlow] = useState<'home'|'start'|'overwhelmed'|'distracted'|'break'|'finished'>('home');
  type ScoutAction = 'start-short-focus' | 'take-break' | 'resume-focus' | 'motivate' | 'celebrate' | 'open-dashboard';
  type Choice = { title:string; detail:string; action?:ScoutAction; page?:'missions'|'workspaces'|'focus'|'overview'; response:string };
  const flows: Record<Exclude<typeof flow,'home'>, {heading:string; message:string; choices:Choice[]}> = {
    start: { heading:"Let’s make starting easier.", message:'We do not need to solve the whole project right now. Choose one small way to begin.', choices:[
      {title:'Start a 25-minute sprint',detail:'Use today’s primary mission if one is selected.',action:'start-short-focus',page:'focus',response:'Your short focus sprint is ready. I will stay nearby.'},
      {title:'Choose a mission first',detail:'Review your tasks and pick the next action.',page:'missions',response:'Let’s choose one clear mission before we begin.'},
      {title:'Prepare my workspace',detail:'Open a saved Coding, Study or Custom workspace.',page:'workspaces',response:'Let’s get your workspace ready.'}
    ]},
    overwhelmed: { heading:'We can make this smaller.', message:'When everything feels like too much, the next step should be small enough to start.', choices:[
      {title:'Break down my task',detail:'Open your mission board and choose a smaller action.',page:'missions',response:'Choose just one small next step. The rest can wait.'},
      {title:'Take a proper break',detail:'Start a timed 10-minute break.',action:'take-break',page:'focus',response:'Your break has started. Take the time you need.'},
      {title:'Give me encouragement',detail:'Ask Scout for a little support.',action:'motivate',response:'I am here with you. One manageable step is enough.'}
    ]},
    distracted: { heading:'A gentle way back.', message:'You are allowed to reset. Choose what would help rather than forcing yourself to continue.', choices:[
      {title:'Return to my focus session',detail:'Resume a paused focus session or acknowledge your return to a running session.',action:'resume-focus',page:'focus',response:'Welcome back. Let’s continue at your pace.'},
      {title:'Take a short break',detail:'Pause focus and start a timed break.',action:'take-break',page:'focus',response:'Your focus session is safely paused. Take a breather.'},
      {title:'Review my next task',detail:'Choose a smaller or different mission.',page:'missions',response:'A clearer next step can make it easier to return.'}
    ]},
    break: { heading:"Let’s take a proper pause.", message:'A break is part of a sustainable work routine, not a failure.', choices:[
      {title:'Start a 10-minute break',detail:'Pause a running focus session and start the break timer.',action:'take-break',page:'focus',response:'Enjoy your break. I will let you know when it ends.'},
      {title:'Open the focus room',detail:'Review your current session and break controls.',page:'focus',response:'Your focus room is ready when you are.'}
    ]},
    finished: { heading:'A win is worth noticing.', message:'You made progress. Let’s record it or celebrate without changing your active focus session.', choices:[
      {title:'Celebrate this progress',detail:'Scout celebrates without ending your focus session.',action:'celebrate',response:'That progress counts. Well done!'},
      {title:'Update my mission',detail:'Mark a task complete or add a progress note.',page:'missions',response:'Let’s record what you accomplished.'}
    ]}
  };
  const perform = async (choice: Choice) => {
    setBusy(true); setError(''); setMessage('');
    try {
      if (choice.action) await window.cys.companionAction(choice.action);
      if (choice.page) onNavigate(choice.page);
      setMessage(choice.response);
      setFlow('home');
    } catch(e) { setError(e instanceof Error ? e.message : 'The action could not be completed.'); }
    finally { setBusy(false); }
  };
  const quick = async (action: ScoutAction, response: string) => perform({title:'Quick action',detail:'',action,response});
  const active = flow === 'home' ? null : flows[flow];
  return <div className="page-content p0-page"><div className="page-heading"><div><div className="eyebrow">YOUR DIGITAL SIDEKICK</div><h1>Spend a moment with Scout.</h1><p>Choose what is happening. Scout will guide you through a practical, offline interaction rather than just showing a generic message.</p></div><div className="p0-heading-art"><img src="./assets/scout-hero.jpg" onError={e => { (e.currentTarget as HTMLImageElement).src = './assets/scout-happy.jpg'; }} alt="Scout"/></div></div>
    {error&&<div className="error-banner">{error}</div>}{message&&<div className="success-banner"><CheckCircle2 size={16}/>{message}</div>}
    <section className="panel p0-panel"><div className="p0-panel-head"><div><div className="eyebrow">SCOUT CHECK-IN</div><h3>What would help right now?</h3></div><button className="button button-light" onClick={()=>void window.cys.openCompanion()}>Open floating Scout</button></div>
      {!active ? <div className="scout-action-grid">
        <button className="scout-action-card" disabled={busy} onClick={()=>setFlow('start')}><span><Zap size={18}/></span><strong>Help me start</strong><small>Find one small action and begin.</small></button>
        <button className="scout-action-card" disabled={busy} onClick={()=>setFlow('overwhelmed')}><span><HeartIcon/></span><strong>I'm overwhelmed</strong><small>Make the next step feel manageable.</small></button>
        <button className="scout-action-card" disabled={busy} onClick={()=>setFlow('distracted')}><span><ArrowRight size={18}/></span><strong>I'm distracted</strong><small>Choose a gentle way back.</small></button>
        <button className="scout-action-card" disabled={busy} onClick={()=>setFlow('break')}><span><Clock3 size={18}/></span><strong>I need a break</strong><small>Start a timed, intentional pause.</small></button>
        <button className="scout-action-card" disabled={busy} onClick={()=>setFlow('finished')}><span><CheckCircle2 size={18}/></span><strong>I finished something</strong><small>Celebrate or record your progress.</small></button>
        <button className="scout-action-card" disabled={busy} onClick={()=>void quick('motivate','Scout has sent you an encouraging message.')}><span><Sparkles size={18}/></span><strong>Motivate me</strong><small>A little encouragement in your chosen style.</small></button>
        <button className="scout-action-card" disabled={busy} onClick={()=>onNavigate('missions')}><span><BookOpen size={18}/></span><strong>Plan today</strong><small>Open your daily mission board.</small></button>
        <button className="scout-action-card" disabled={busy} onClick={()=>onNavigate('workspaces')}><span><BriefcaseBusiness size={18}/></span><strong>Prepare a workspace</strong><small>Choose Coding, Study or another preset.</small></button>
      </div> : <div className="scout-flow-panel"><div className="scout-flow-copy"><div className="eyebrow">A MOMENT WITH SCOUT</div><h3>{active.heading}</h3><p>{active.message}</p></div><div className="scout-flow-choices">{active.choices.map(choice=><button key={choice.title} className="scout-flow-choice" disabled={busy} onClick={()=>void perform(choice)}><span><strong>{choice.title}</strong><small>{choice.detail}</small></span><ArrowRight size={16}/></button>)}</div><button className="button button-ghost" disabled={busy} onClick={()=>setFlow('home')}>Back to Scout</button></div>}
    </section>
    <section className="panel p0-panel"><div className="eyebrow">SCOUT'S PROMISE</div><h3>Support, never surveillance.</h3><p className="small-muted">Scout uses your explicit preferences and selected focus context. It does not diagnose your mood, read your documents, capture keystrokes or make assumptions about your intent. These interactions use predefined decision flows and work offline.</p></section>
  </div>;
}

function HeartIcon(){return <span aria-hidden="true">♥</span>;}


export function RoutinesPage({ activeSession, activeBreak, onNavigate }: { activeSession: FocusSession | null; activeBreak: BreakSession | null; onNavigate: (page: 'missions' | 'workspaces' | 'focus') => void }) {
  const [routines, setRoutines] = useState<RoutineRecord[]>([]);
  const [run, setRun] = useState<RoutineRun | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState<RoutineStep[]>([]);
  const [stepKind, setStepKind] = useState<RoutineStepKind>('focus');
  const [stepTitle, setStepTitle] = useState('Complete a focused work block');
  const [stepDuration, setStepDuration] = useState('50');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [completedRoutineName, setCompletedRoutineName] = useState('');
  const [runHistory, setRunHistory] = useState<RoutineRun[]>([]);
  const refresh = async () => {
    const [items, active, history] = await Promise.all([window.cys.routinesList(), window.cys.getActiveRoutine(), window.cys.routinesHistory(12)]);
    setRoutines(items); setRun(active); setRunHistory(history);
  };
  useEffect(() => { void refresh().catch(e => setError(e instanceof Error ? e.message : 'Could not load routines.')); }, []);
  const perform = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await refresh(); if (success) setNotice(success); }
    catch (e) { setError(e instanceof Error ? e.message : 'The routine action could not be completed.'); }
    finally { setBusy(false); }
  };
  const addStep = () => {
    if (!stepTitle.trim() || steps.length >= 12) return;
    setSteps(current => [...current, { id: `step-${Date.now()}-${current.length}`, kind: stepKind, title: stepTitle.trim(), durationMinutes: ['focus', 'break'].includes(stepKind) ? Number(stepDuration) : null, workspacePresetId: null }]);
    setStepTitle(stepKind === 'focus' ? 'Complete a focused work block' : stepKind === 'break' ? 'Take a short break' : '');
  };
  const create = (event: React.FormEvent) => {
    event.preventDefault();
    void perform(async () => {
      await window.cys.createRoutine({ name: name.trim(), description: description.trim(), steps });
      setName(''); setDescription(''); setSteps([]);
    }, 'Your routine has been saved.');
  };
  const currentStep = run?.steps[run.currentStepIndex] ?? null;
  const doStepAction = async () => {
    if (!currentStep) return;
    if (currentStep.kind === 'review_missions') { onNavigate('missions'); return; }
    if (currentStep.kind === 'workspace') { onNavigate('workspaces'); return; }
    if (currentStep.kind === 'focus') {
      if (activeSession) { onNavigate('focus'); return; }
      await perform(() => window.cys.startFocus({ taskTitle: currentStep.title, plannedMinutes: currentStep.durationMinutes ?? 50 }), 'Focus step started. Return here when you finish.');
      return;
    }
    if (currentStep.kind === 'break') {
      await perform(() => window.cys.startBreak({ plannedMinutes: currentStep.durationMinutes ?? 10, kind: (currentStep.durationMinutes ?? 10) >= 20 ? 'long' : 'short' }), 'Your timed break has started. Scout will let you know when it is complete.');
      return;
    }
    setNotice('Take a moment to record what went well, then mark this reflection step complete.');
  };
  const completeStep = () => void perform(async () => { const next = await window.cys.completeRoutineStep(); setRun(next); if (next?.status === 'completed') setCompletedRoutineName(next.routineName); }, 'Routine progress saved.');

  return <div className="page-content p0-page">
    <div className="page-heading"><div><div className="eyebrow">REPEATABLE WORKFLOWS</div><h1>Build a routine that supports you.</h1><p>Save a sequence of small actions and start it whenever you need a reliable way to begin.</p></div><div className="p0-heading-art"><img src="./assets/scout-focused.jpg" onError={e => { (e.currentTarget as HTMLImageElement).src = './assets/scout-happy.jpg'; }} alt="Scout ready for a routine"/></div></div>
    {error && <div className="error-banner">{error}<button onClick={() => setError('')}>×</button></div>}
    {notice && <div className="success-banner"><CheckCircle2 size={16}/>{notice}</div>}
    {run && currentStep && <section className="panel p0-panel routine-active-panel">
      <div className="p0-panel-head"><div><div className="eyebrow">ROUTINE IN PROGRESS</div><h3>{run.routineName}</h3></div><span className="p0-count">Step {run.currentStepIndex + 1} of {run.steps.length}</span></div>
      <div className="p0-progress"><i style={{ width: `${run.currentStepIndex / run.steps.length * 100}%` }}/></div>
      <div className="routine-current-step"><span className="routine-step-kind">{currentStep.kind.replaceAll('_', ' ')}</span><h2>{currentStep.title}</h2><p>{currentStep.durationMinutes ? `${currentStep.durationMinutes} minute step` : 'Complete this step at your own pace.'}</p></div>
      <div className="routine-step-actions">
        <button className="button button-light" onClick={() => void doStepAction()} disabled={busy || (currentStep.kind === 'break' && Boolean(activeBreak))}>{currentStep.kind === 'review_missions' ? 'Open daily missions' : currentStep.kind === 'workspace' ? 'Open workspaces' : currentStep.kind === 'focus' ? activeSession ? 'Go to focus room' : 'Start focus step' : currentStep.kind === 'break' ? 'Begin break' : 'Start reflection'}</button>
        <button className="button button-dark" onClick={completeStep} disabled={busy || (currentStep.kind === 'focus' && Boolean(activeSession)) || (currentStep.kind === 'break' && Boolean(activeBreak))}>Complete this step <ArrowRight size={15}/></button>
        <button className="button button-ghost" onClick={() => void perform(() => window.cys.cancelRoutine(), 'Routine cancelled.')} disabled={busy}>Cancel routine</button>
      </div>
      <div className="routine-step-list">{run.steps.map((step,index)=><div className={`routine-step-row ${index<run.currentStepIndex?'done':index===run.currentStepIndex?'current':''}`} key={step.id}><span>{index<run.currentStepIndex?<CheckCircle2 size={17}/>:index+1}</span><div><strong>{step.title}</strong><small>{step.kind.replaceAll('_',' ')}{step.durationMinutes?` · ${step.durationMinutes} min`:''}</small></div></div>)}</div>
    </section>}
    {completedRoutineName && <section className="panel p0-panel"><div className="success-banner"><CheckCircle2 size={17}/> You completed {completedRoutineName}. Scout is proud of the progress you made.</div><button className="button button-light" onClick={()=>setCompletedRoutineName('')}>Dismiss</button></section>}
    <section className="panel p0-panel"><div className="p0-panel-head"><div><div className="eyebrow">STARTER ROUTINES</div><h3>Choose a proven starting point</h3></div><span className="p0-count">{routines.length} saved</span></div>
      <div className="routine-library">{routines.map(item=><article className="routine-card" key={item.id}><div className="routine-card-top"><span className="routine-card-icon"><BookOpen size={18}/></span>{item.isBuiltIn&&<span className="category-tag productive">Starter</span>}</div><h4>{item.name}</h4><p>{item.description}</p><small>{item.steps.length} steps · {item.steps.filter(s=>s.durationMinutes).reduce((sum,s)=>sum+(s.durationMinutes??0),0)} planned minutes</small><div className="routine-card-actions"><button className="button button-dark" disabled={busy||Boolean(run)||Boolean(activeSession)||Boolean(activeBreak)} onClick={()=>void perform(async()=>{setCompletedRoutineName('');const next=await window.cys.startRoutine(item.id);setRun(next);},'Routine started. Scout is ready to go.')}>Start routine</button>{!item.isBuiltIn&&<button className="icon-button" title="Delete routine" disabled={busy||run?.routineId===item.id} onClick={()=>void perform(()=>window.cys.deleteRoutine(item.id))}><Trash2 size={15}/></button>}</div></article>)}</div>
    </section>
    <section className="panel p0-panel"><div className="p0-panel-head"><div><div className="eyebrow">ROUTINE HISTORY</div><h3>Recent routines</h3></div><span className="p0-count">{runHistory.length} runs</span></div>{runHistory.length ? <div className="routine-history-list">{runHistory.map(item=><div className="p0-task-row" key={item.id}><div className="p0-task-main"><strong>{item.routineName}</strong><span>{new Date(item.startedAt).toLocaleString()} · {Math.min(item.currentStepIndex,item.steps.length)}/{item.steps.length} steps</span></div><span className={`category-tag ${item.status==='completed'?'productive':item.status==='running'?'unclassified':'distracting'}`}>{item.status.replaceAll('_',' ')}</span></div>)}</div> : <p className="small-muted">Completed and cancelled routine runs will appear here.</p>}</section>
    <section className="panel p0-panel"><div className="eyebrow">CUSTOM ROUTINE BUILDER</div><h3>Create your own sequence</h3><form onSubmit={create} className="p0-form-grid"><label>Routine name<input value={name} onChange={e=>setName(e.target.value)} maxLength={100} placeholder="e.g. My evening study routine"/></label><label>Description<input value={description} onChange={e=>setDescription(e.target.value)} maxLength={1000} placeholder="What does this routine help you do?"/></label><label>Step type<select value={stepKind} onChange={e=>{const kind=e.target.value as RoutineStepKind;setStepKind(kind);setStepTitle(kind==='focus'?'Complete a focused work block':kind==='break'?'Take a short break':kind==='workspace'?'Prepare a workspace':kind==='review_missions'?"Review today's missions":'Reflect on progress');}}><option value="review_missions">Review missions</option><option value="workspace">Prepare workspace</option><option value="focus">Focus session</option><option value="break">Break</option><option value="reflection">Reflection</option></select></label><label>Step title<input value={stepTitle} onChange={e=>setStepTitle(e.target.value)} maxLength={120}/></label>{['focus','break'].includes(stepKind)&&<label>Duration in minutes<input type="number" min={1} max={240} value={stepDuration} onChange={e=>setStepDuration(e.target.value)}/></label>}<button type="button" className="button button-light" onClick={addStep} disabled={!stepTitle.trim()||steps.length>=12}><Plus size={15}/> Add step</button>
        <div className="routine-builder-steps p0-wide">{steps.map((step,index)=><div className="routine-builder-step" key={step.id}><span>{index+1}</span><div><strong>{step.title}</strong><small>{step.kind.replaceAll('_',' ')}{step.durationMinutes?` · ${step.durationMinutes} min`:''}</small></div><button type="button" className="icon-button" onClick={()=>setSteps(current=>current.filter(item=>item.id!==step.id))}><Trash2 size={14}/></button></div>)}{!steps.length&&<p className="small-muted">Add at least one step to create a routine. You can reorder steps in a later release.</p>}</div>
        <button className="button button-dark" disabled={busy||!name.trim()||steps.length===0}><Save size={15}/> Save custom routine</button>
      </form>
    </section>
    <div className="p0-note"><ShieldCheck size={16}/> Routines are local, manually started checklists. They do not run background scripts or launch applications without your confirmation.</div>
  </div>;
}
