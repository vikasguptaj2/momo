// Import only user work. An export can be shared, so it cannot establish trust
// in applications, automation steps, remote identities or Scout permissions.
const portable = new Set([
  'projects', 'tasks', 'daily_plan_items', 'task_history', 'breadcrumbs',
  'focus_sessions', 'break_sessions', 'session_reflections', 'mood_checkins',
  'activity_segments', 'idle_segments', 'distraction_events', 'recovery_events',
  'p2_browser_events', 'p2_protection_history', 'p2_calendar_events'
]);

export function canImportWork(table: string, rows: unknown[]) {
  if (!portable.has(table)) return false;
  const key = table === 'daily_plan_items' ? 'task_id' : 'id';
  return rows.every(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const item = row as Record<string, unknown>;
    if (typeof item[key] !== 'string' || !item[key]) return false;
    if (table === 'daily_plan_items' && (typeof item.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date))) return false;
    if (table === 'focus_sessions' || table === 'break_sessions') {
      return item.status === 'completed' || item.status === 'cancelled';
    }
    return true;
  });
}

export function redactWorkspace(table: string, rows: Record<string, unknown>[]) {
  const config = table === 'workspace_presets' ? 'config_json' : table === 'workspace_runs' ? 'config_snapshot_json' : null;
  if (config) {
    for (const row of rows) {
      try {
        const source = JSON.parse(String(row[config]));
        const safe = ['id','kind','name','projectId','intentionTemplate','focusMinutes','breakMinutes','scoutMode'];
        row[config] = JSON.stringify(Object.fromEntries(safe.map(k => [k, source[k]])));
      } catch { row[config] = '{}'; }
      if ('launch_results_json' in row) row.launch_results_json = '[]';
    }
  }
  if (table === 'p2_workspace_apps') {
    for (const row of rows) Object.assign(row, { arguments_json: '[]', health_check_target: '', working_directory: '', executable_path: '' });
  }
  return rows;
}
