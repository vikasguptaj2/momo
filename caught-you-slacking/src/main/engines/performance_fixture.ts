import type Database from 'better-sqlite3';

export interface PerformanceFixtureOptions { days?: number; activitySamplesPerDay?: number }

/** Seeds a deterministic, content-free year of realistic local analytics data for perf checks. */
export function seedYearPerformanceFixture(db: Database.Database, options: PerformanceFixtureOptions = {}): { days: number; activitySamples: number; focusSessions: number; browserEvents: number } {
  const days = Math.max(365, Math.floor(options.days ?? 365));
  const activitySamplesPerDay = Math.max(1, Math.floor(options.activitySamplesPerDay ?? 80));
  const endAt = Date.now();
  const startAt = endAt - days * 86_400_000;
  const isoAt = (ms: number) => new Date(ms).toISOString();
  const insertProject = db.prepare("INSERT INTO projects(id,name,description,status,color,created_at,updated_at) VALUES('perf-project','Synthetic project','Fixture only','active','#345d96',?,?)");
  const insertTask = db.prepare("INSERT INTO tasks(id,title,description,project_id,status,priority,estimated_minutes,due_at,parent_task_id,sort_order,is_archived,created_at,updated_at,completed_at) VALUES(?,?,'Synthetic fixture','perf-project',?,'medium',30,NULL,NULL,?,0,?,?,?)");
  const insertActivity = db.prepare('INSERT INTO activity_segments(id,app_name,window_title,category,started_at,ended_at,duration_seconds,focus_session_id) VALUES(?,?,?,?,?,?,?,?)');
  const insertFocus = db.prepare('INSERT INTO focus_sessions(id,task_id,task_title,started_at,resumed_at,ended_at,planned_minutes,accumulated_seconds,status,workspace_run_id) VALUES(?,?,?, ?,NULL,?,?,? ,?,NULL)');
  const insertBreak = db.prepare("INSERT INTO break_sessions(id,focus_session_id,kind,planned_minutes,started_at,resumed_at,ended_at,accumulated_seconds,status,outcome) VALUES(?,?,'short',5,?,NULL,?,300,'completed','rested')");
  const insertBrowser = db.prepare("INSERT INTO p2_browser_events(id,domain,category,started_at,duration_seconds,focus_session_id,workspace_id,source,browser,browser_profile,idempotency_key) VALUES(?,?,'productive',?,120,NULL,NULL,'fixture','chrome','default',NULL)");
  const insertWorkspace = db.prepare("INSERT INTO workspace_runs(id,preset_id,preset_name,task_title,focus_minutes,status,launch_results_json,started_at,completed_at,focus_session_id,config_snapshot_json) VALUES(?,NULL,'Synthetic workspace','Synthetic task',50,'completed','[]',?, ?,NULL,'{}')");
  const insertDistraction = db.prepare("INSERT INTO distraction_events(id,app_name,created_at,focus_session_id,message) VALUES(?,'SyntheticApp.exe',?,NULL,'Synthetic fixture event')");
  const insertRecovery = db.prepare("INSERT INTO recovery_events(id,focus_session_id,app_name,action,outcome,created_at) VALUES(?,NULL,'SyntheticApp.exe','return','successful',?)");

  const transaction = db.transaction(() => {
    insertProject.run(isoAt(startAt), isoAt(endAt));
    const taskCount = Math.min(600, days * 2);
    for (let i = 0; i < taskCount; i++) {
      const created = isoAt(startAt + Math.floor((endAt - startAt) * i / Math.max(1, taskCount)));
      const complete = i % 3 === 0 ? created : null;
      insertTask.run(`perf-task-${i}`, `Synthetic task ${i}`, complete ? 'completed' : 'todo', i, created, created, complete);
    }
    for (let day = 0; day < days; day++) {
      const dayStart = startAt + day * 86_400_000;
      for (let sample = 0; sample < activitySamplesPerDay; sample++) {
        const at = dayStart + sample * Math.floor(86_400_000 / activitySamplesPerDay);
        const duration = 60 + (sample % 241);
        insertActivity.run(`perf-activity-${day}-${sample}`, sample % 4 === 0 ? 'SyntheticBrowser.exe' : 'SyntheticEditor.exe', null, sample % 4 === 0 ? 'unclassified' : 'productive', isoAt(at), isoAt(at + duration * 1000), duration, null);
      }
      for (let session = 0; session < 2; session++) {
        const at = dayStart + 9 * 3_600_000 + session * 2 * 3_600_000;
        const id = `perf-focus-${day}-${session}`;
        insertFocus.run(id, `perf-task-${(day * 2 + session) % taskCount}`, 'Synthetic focus task', isoAt(at), isoAt(at + 50 * 60_000), 50, 3000, 'completed');
        insertBreak.run(`perf-break-${day}-${session}`, id, isoAt(at + 50 * 60_000), isoAt(at + 55 * 60_000));
      }
      for (let sample = 0; sample < 5; sample++) {
        insertBrowser.run(`perf-browser-${day}-${sample}`, `site${sample}.example`, isoAt(dayStart + sample * 3600_000));
      }
      insertWorkspace.run(`perf-workspace-${day}`, isoAt(dayStart + 10 * 3600_000), isoAt(dayStart + 11 * 3600_000));
      insertDistraction.run(`perf-distraction-${day}`, isoAt(dayStart + 12 * 3600_000));
      insertRecovery.run(`perf-recovery-${day}`, isoAt(dayStart + 12 * 3600_000 + 30_000));
    }
  });
  transaction();
  return { days, activitySamples: days * activitySamplesPerDay, focusSessions: days * 2, browserEvents: days * 5 };
}
