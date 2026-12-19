import type Database from 'better-sqlite3';
import type { WorkspaceService } from './workspace.js';
import type { P1Service } from './p1.js';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { access, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join } from 'node:path';
import {
  isScheduledWindowActive,
  evaluateAppProtection,
  generateDnrRules,
  calculateNextProtectionSchedule,
  isSystemExemptApp
} from '../engines/protection_engine.js';
import {
  evaluateCondition,
  calculateNextRunTime,
  calculateMissedRunDecision,
  generateExecutionKey,
  sanitizeErrorMessage,
  validateConditionDepth,
  isHighRiskAction,
  AUTOMATION_RUNTIME_DISCLAIMER,
  type P2ConditionContext
} from '../engines/workflow_engine.js';
import { getZonedDayRange, isValidIanaTimezone } from '../../shared/schedule.js';
import {
  parseGoogleEvent,
  parseMicrosoftEvent,
  computeBusyWindows,
  computeAvailableSlots,
  checkMeetingOverlap,
  generateFocusSuggestions,
  detectTaskCalendarDrift,
  type NormalizedCalendarEvent
} from '../engines/calendar_engine.js';
import {
  calculateEstimateAccuracy,
  calculateCategoryBreakdown,
  calculateDailyTrend,
  calculateComparison,
  calculateRestRhythm,
  calculateDistractionAnalysis,
  calculateWorkspacePerformance,
  calculateProjectTrends,
  FOREGROUND_OBSERVATION_CAVEAT,
  type RawTask,
  type RawFocusSession,
  type RawBreakSession,
  type RawActivitySegment,
  type RawBrowserEvent,
  type RawWorkspaceRun,
  type RawDistractionEvent,
  type RawRecoveryEvent,
  type RawProject
} from '../engines/analytics_engine.js';
import type {
  P2Analytics,
  DataExportPackage,
  DataImportPreviewResult,
  DataImportExecutionResult,
  DataImportPreviewItem
} from '../../shared/types.js';
import type { DatabaseBackupItem, BackupVerificationResult, StagedRestoreResult } from '../../shared/types.js';
import type { Storage } from '../database/storage.js';
import type {
  P2Frequency,
  P2TriggerType,
  P2MissedRunPolicy,
  P2WorkflowAction,
  P2WorkflowStep,
  P2Condition,
  P2StepTimelineItem,
  P2AutomationInput,
  P2WorkspaceAppInput,
  P2WebsiteRuleInput,
  P2ProtectionProfileInput,
  P2ProtectionRuleInput,
  P2CustomizationInput,
  P2CustomizationConfig,
  P2RoutineJob,
  P2MissedRunItem,
  P2AutomationDryRunResult,
  CalendarEventItem,
  CalendarSource,
  CalendarScheduleView,
  FocusBlockSuggestion,
  MeetingOverlapWarning,
  TaskCalendarSyncItem,
  TaskRecord,
  ProtectionProfileRecord,
  ProtectionRuleRecord,
  ProtectionScheduleWindow,
  ProtectionHistoryItem,
  ProtectionStateView,
  AppEnforcementResult,
  DnrRule,
  P2CustomizationProfile,
  CustomizationPreview,
  EffectiveCustomizationResolution,
  ScoutPosition,
  CustomDurationPreset
} from '../../shared/types.js';
import {
  validateCustomizationInput,
  resolveEffectiveCustomization,
  generateCustomizationPreview,
  exportCustomizationPackage,
  importCustomizationPackage,
  DEFAULT_CUSTOMIZATION_CONFIG
} from '../engines/customization_engine.js';
import {
  DEFAULT_DASHBOARD_LAYOUT,
  getRoleCustomizationPreset,
  toCustomizationInput,
  validateDashboardLayout,
  type DashboardLayoutItem,
  type RoleCustomizationPresetId
} from '../../shared/customization_presets.js';

type Provider = 'google' | 'microsoft';
type Frequency = P2Frequency;
type AutomationAction = P2WorkflowAction;
type Encryptor = { encrypt(value: string): string; decrypt(value: string): string };

export type { P2AutomationInput, P2WorkspaceAppInput, P2WebsiteRuleInput, P2ProtectionProfileInput, P2ProtectionRuleInput, P2CustomizationInput };

const iso = () => new Date().toISOString();
const json = <T>(value: string, fallback: T): T => { try { return JSON.parse(value) as T; } catch { return fallback; } };
const safeText = (value: unknown, max: number, label: string) => { if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`Invalid ${label}.`); return value.trim(); };
const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function assertProvider(provider: unknown): asserts provider is Provider { if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unsupported calendar provider.'); }
const assertBoolean = (value: unknown, label: string) => { if (typeof value !== 'boolean') throw new Error(`${label} must be true or false.`); };

import { canImportWork, redactWorkspace } from './portable.js';

export class P2Service {
  private actionExecutor?: (action: P2WorkflowAction, stepName: string) => Promise<string>;
  private contextProvider?: () => Promise<P2ConditionContext> | P2ConditionContext;
  private stagedRestorePreview: StagedRestoreResult | null = null;
  private pendingRolePresetPreview: { id: RoleCustomizationPresetId; at: number } | null = null;

  setActionExecutor(executor: (action: P2WorkflowAction, stepName: string) => Promise<string>) {
    this.actionExecutor = executor;
  }

  setContextProvider(provider: () => Promise<P2ConditionContext> | P2ConditionContext) {
    this.contextProvider = provider;
  }

  setStorage(storage: Storage) {
    this.storage = storage;
  }

  constructor(private db: Database.Database, private vault: Encryptor, private storage?: Storage, private roleStarterServices?: { workspace: Pick<WorkspaceService, 'ensureRoleStarterPreset'>; p1: Pick<P1Service, 'ensureRoleStarterRitual'> }) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', color TEXT NOT NULL DEFAULT '#D6A84B', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', project_id TEXT, status TEXT NOT NULL DEFAULT 'todo', priority TEXT NOT NULL DEFAULT 'medium', estimated_minutes INTEGER, due_at TEXT, parent_task_id TEXT, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, completed_at TEXT);
      CREATE TABLE IF NOT EXISTS focus_sessions (id TEXT PRIMARY KEY, task_id TEXT, task_title TEXT NOT NULL, started_at TEXT NOT NULL, resumed_at TEXT, ended_at TEXT, planned_minutes INTEGER NOT NULL, accumulated_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, workspace_run_id TEXT);
      CREATE TABLE IF NOT EXISTS break_sessions (id TEXT PRIMARY KEY, focus_session_id TEXT, kind TEXT NOT NULL DEFAULT 'short', planned_minutes INTEGER NOT NULL, started_at TEXT NOT NULL, resumed_at TEXT, ended_at TEXT, accumulated_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT 'rested', reflection_note TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS activity_segments (id TEXT PRIMARY KEY, app_name TEXT NOT NULL, window_title TEXT, category TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT NOT NULL, duration_seconds INTEGER NOT NULL, focus_session_id TEXT);
      CREATE TABLE IF NOT EXISTS workspace_presets (id TEXT PRIMARY KEY, name TEXT NOT NULL, config_json TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS workspace_runs (id TEXT PRIMARY KEY, preset_id TEXT, preset_name TEXT NOT NULL, task_title TEXT NOT NULL, focus_minutes INTEGER NOT NULL, status TEXT NOT NULL, launch_results_json TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, focus_session_id TEXT, config_snapshot_json TEXT NOT NULL DEFAULT '{}');
      CREATE TABLE IF NOT EXISTS distraction_events (id TEXT PRIMARY KEY, app_name TEXT NOT NULL, created_at TEXT NOT NULL, focus_session_id TEXT);
      CREATE TABLE IF NOT EXISTS recovery_events (id TEXT PRIMARY KEY, app_name TEXT NOT NULL, action TEXT NOT NULL, outcome TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS user_profile (id TEXT PRIMARY KEY, display_name TEXT NOT NULL DEFAULT '', timezone TEXT NOT NULL DEFAULT 'UTC');
      CREATE TABLE IF NOT EXISTS p2_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS p2_automations (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
        frequency TEXT NOT NULL, time_of_day TEXT NOT NULL DEFAULT '09:00', scheduled_at TEXT, weekdays_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
        interval_minutes INTEGER NOT NULL DEFAULT 60, action_json TEXT NOT NULL, permission_granted INTEGER NOT NULL DEFAULT 0,
        next_run_at TEXT, last_run_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_p2_automations_due ON p2_automations(enabled,next_run_at);
      CREATE TABLE IF NOT EXISTS p2_automation_runs (
        id TEXT PRIMARY KEY, automation_id TEXT NOT NULL, status TEXT NOT NULL, triggered_at TEXT NOT NULL,
        completed_at TEXT, result TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_p2_automation_runs ON p2_automation_runs(automation_id,triggered_at DESC);
      CREATE TABLE IF NOT EXISTS p2_workspace_apps (
        id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, label TEXT NOT NULL, executable_path TEXT NOT NULL,
        arguments_json TEXT NOT NULL DEFAULT '[]', working_directory TEXT NOT NULL DEFAULT '', launch_order INTEGER NOT NULL DEFAULT 0,
        delay_seconds INTEGER NOT NULL DEFAULT 0, required INTEGER NOT NULL DEFAULT 0, health_check TEXT NOT NULL DEFAULT 'process_spawn',
        health_check_target TEXT NOT NULL DEFAULT '', target_display_index INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_p2_workspace_apps ON p2_workspace_apps(preset_id,launch_order);
      CREATE TABLE IF NOT EXISTS p2_website_rules (
        id TEXT PRIMARY KEY, domain TEXT NOT NULL, category TEXT NOT NULL, action TEXT NOT NULL DEFAULT 'track',
        workspace_id TEXT, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        UNIQUE(domain,workspace_id)
      );
      CREATE TABLE IF NOT EXISTS p2_website_exceptions (id TEXT PRIMARY KEY,domain TEXT NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS idx_p2_website_exceptions_expires ON p2_website_exceptions(expires_at);
      CREATE TABLE IF NOT EXISTS p2_browser_events (
        id TEXT PRIMARY KEY, domain TEXT NOT NULL, category TEXT NOT NULL, started_at TEXT NOT NULL,
        duration_seconds INTEGER NOT NULL, focus_session_id TEXT, workspace_id TEXT, source TEXT NOT NULL DEFAULT 'extension'
      );
      CREATE INDEX IF NOT EXISTS idx_p2_browser_events_started ON p2_browser_events(started_at);
      CREATE TABLE IF NOT EXISTS p2_protection_profiles (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
        workspace_id TEXT, focus_session_only INTEGER NOT NULL DEFAULT 0,
        strict_mode_enabled INTEGER NOT NULL DEFAULT 0, strict_mode_acknowledged_at TEXT,
        scheduled_windows_json TEXT NOT NULL DEFAULT '[]', active_until TEXT, paused_until TEXT,
        emergency_override_until TEXT, break_override_enabled INTEGER NOT NULL DEFAULT 1,
        activation_source TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS p2_protection_rules (
        id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, entity_type TEXT NOT NULL, pattern TEXT NOT NULL,
        action TEXT NOT NULL, rule_type TEXT NOT NULL DEFAULT 'blocklist', reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS p2_protection_history (
        id TEXT PRIMARY KEY,
        profile_id TEXT,
        profile_name TEXT NOT NULL,
        event_type TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_name TEXT NOT NULL,
        action_taken TEXT NOT NULL,
        rule_reason TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_p2_protection_history_created ON p2_protection_history(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_p2_protection_history_profile ON p2_protection_history(profile_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS p2_calendar_connections (
        provider TEXT PRIMARY KEY, client_id TEXT NOT NULL DEFAULT '', tenant_id TEXT NOT NULL DEFAULT 'common',
        account_email TEXT NOT NULL DEFAULT '', encrypted_access_token TEXT NOT NULL DEFAULT '',
        encrypted_refresh_token TEXT NOT NULL DEFAULT '', expires_at TEXT, connected INTEGER NOT NULL DEFAULT 0,
        last_sync_at TEXT, scopes_json TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE IF NOT EXISTS p2_calendar_events (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, provider_event_id TEXT NOT NULL, title TEXT NOT NULL,
        start_at TEXT NOT NULL, end_at TEXT NOT NULL, all_day INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'confirmed', updated_at TEXT NOT NULL DEFAULT '', UNIQUE(provider,provider_event_id)
      );
      CREATE INDEX IF NOT EXISTS idx_p2_calendar_events_start ON p2_calendar_events(start_at);
      CREATE TABLE IF NOT EXISTS p2_customization_profiles (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, config_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS p2_routine_jobs (
        job_id TEXT PRIMARY KEY,
        routine_id TEXT NOT NULL,
        scheduled_for TEXT NOT NULL,
        claimed_at TEXT,
        claim_token TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        result TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT UNIQUE NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_p2_routine_jobs_claim ON p2_routine_jobs(status, scheduled_for, claimed_at);
      CREATE INDEX IF NOT EXISTS idx_p2_routine_jobs_routine ON p2_routine_jobs(routine_id, scheduled_for DESC);
      CREATE TABLE IF NOT EXISTS p2_schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
    `);
    const automationColumns = db.pragma('table_info(p2_automations)') as Array<{name:string}>;
    if (!automationColumns.some(column => column.name === 'scheduled_at')) db.exec('ALTER TABLE p2_automations ADD COLUMN scheduled_at TEXT');
    if (!automationColumns.some(c => c.name === 'trigger_type')) db.exec("ALTER TABLE p2_automations ADD COLUMN trigger_type TEXT NOT NULL DEFAULT 'time'");
    if (!automationColumns.some(c => c.name === 'trigger_config_json')) db.exec("ALTER TABLE p2_automations ADD COLUMN trigger_config_json TEXT NOT NULL DEFAULT '{}'");
    if (!automationColumns.some(c => c.name === 'steps_json')) db.exec('ALTER TABLE p2_automations ADD COLUMN steps_json TEXT');
    if (!automationColumns.some(c => c.name === 'conditions_json')) db.exec('ALTER TABLE p2_automations ADD COLUMN conditions_json TEXT');
    if (!automationColumns.some(c => c.name === 'missed_run_policy')) db.exec("ALTER TABLE p2_automations ADD COLUMN missed_run_policy TEXT NOT NULL DEFAULT 'skip'");
    if (!automationColumns.some(c => c.name === 'timezone')) db.exec("ALTER TABLE p2_automations ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC'");
    if (!automationColumns.some(c => c.name === 'day_of_month')) db.exec('ALTER TABLE p2_automations ADD COLUMN day_of_month INTEGER');
    if (!automationColumns.some(c => c.name === 'execution_state')) db.exec("ALTER TABLE p2_automations ADD COLUMN execution_state TEXT NOT NULL DEFAULT 'idle'");
    if (!automationColumns.some(c => c.name === 'active_run_id')) db.exec('ALTER TABLE p2_automations ADD COLUMN active_run_id TEXT');
    if (!automationColumns.some(c => c.name === 'run_without_asking')) db.exec("ALTER TABLE p2_automations ADD COLUMN run_without_asking INTEGER NOT NULL DEFAULT 0");

    const runColumns = db.pragma('table_info(p2_automation_runs)') as Array<{name:string}>;
    if (!runColumns.some(c => c.name === 'trigger_type')) db.exec("ALTER TABLE p2_automation_runs ADD COLUMN trigger_type TEXT NOT NULL DEFAULT 'time'");
    if (!runColumns.some(c => c.name === 'execution_key')) db.exec('ALTER TABLE p2_automation_runs ADD COLUMN execution_key TEXT');
    if (!runColumns.some(c => c.name === 'current_step_index')) db.exec('ALTER TABLE p2_automation_runs ADD COLUMN current_step_index INTEGER NOT NULL DEFAULT 0');
    if (!runColumns.some(c => c.name === 'steps_timeline_json')) db.exec("ALTER TABLE p2_automation_runs ADD COLUMN steps_timeline_json TEXT NOT NULL DEFAULT '[]'");
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_p2_automation_runs_key ON p2_automation_runs(execution_key) WHERE execution_key IS NOT NULL;');
    db.exec('CREATE INDEX IF NOT EXISTS idx_p2_automations_trigger ON p2_automations(enabled,trigger_type);');

    const appColumns = db.pragma('table_info(p2_workspace_apps)') as Array<{name:string}>;
    if (!appColumns.some(c => c.name === 'delay_seconds')) db.exec("ALTER TABLE p2_workspace_apps ADD COLUMN delay_seconds INTEGER NOT NULL DEFAULT 0");
    if (!appColumns.some(c => c.name === 'required')) db.exec("ALTER TABLE p2_workspace_apps ADD COLUMN required INTEGER NOT NULL DEFAULT 0");
    if (!appColumns.some(c => c.name === 'health_check')) db.exec("ALTER TABLE p2_workspace_apps ADD COLUMN health_check TEXT NOT NULL DEFAULT 'process_spawn'");
    if (!appColumns.some(c => c.name === 'health_check_target')) db.exec("ALTER TABLE p2_workspace_apps ADD COLUMN health_check_target TEXT NOT NULL DEFAULT ''");
    if (!appColumns.some(c => c.name === 'target_display_index')) db.exec("ALTER TABLE p2_workspace_apps ADD COLUMN target_display_index INTEGER NOT NULL DEFAULT 0");
    if (!appColumns.some(c => c.name === 'depends_on_json')) db.exec("ALTER TABLE p2_workspace_apps ADD COLUMN depends_on_json TEXT NOT NULL DEFAULT '[]'");
    if (!appColumns.some(c => c.name === 'wait_for_timeout_seconds')) db.exec("ALTER TABLE p2_workspace_apps ADD COLUMN wait_for_timeout_seconds INTEGER NOT NULL DEFAULT 15");

    const browserColumns = db.pragma('table_info(p2_browser_events)') as Array<{name:string}>;
    if (!browserColumns.some(c => c.name === 'browser')) db.exec("ALTER TABLE p2_browser_events ADD COLUMN browser TEXT NOT NULL DEFAULT 'chrome'");
    if (!browserColumns.some(c => c.name === 'browser_profile')) db.exec("ALTER TABLE p2_browser_events ADD COLUMN browser_profile TEXT NOT NULL DEFAULT 'default'");
    if (!browserColumns.some(c => c.name === 'idempotency_key')) db.exec("ALTER TABLE p2_browser_events ADD COLUMN idempotency_key TEXT");
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_p2_browser_events_idempotency ON p2_browser_events(idempotency_key) WHERE idempotency_key IS NOT NULL;');

    const calConnCols = db.pragma('table_info(p2_calendar_connections)') as Array<{name:string}>;
    if (!calConnCols.some(c => c.name === 'sync_token')) db.exec("ALTER TABLE p2_calendar_connections ADD COLUMN sync_token TEXT NOT NULL DEFAULT ''");
    if (!calConnCols.some(c => c.name === 'delta_link')) db.exec("ALTER TABLE p2_calendar_connections ADD COLUMN delta_link TEXT NOT NULL DEFAULT ''");
    if (!calConnCols.some(c => c.name === 'last_error')) db.exec("ALTER TABLE p2_calendar_connections ADD COLUMN last_error TEXT NOT NULL DEFAULT ''");
    if (!calConnCols.some(c => c.name === 'display_name')) db.exec("ALTER TABLE p2_calendar_connections ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");

    const calEvtCols = db.pragma('table_info(p2_calendar_events)') as Array<{name:string}>;
    if (!calEvtCols.some(c => c.name === 'calendar_id')) db.exec("ALTER TABLE p2_calendar_events ADD COLUMN calendar_id TEXT NOT NULL DEFAULT 'primary'");
    if (!calEvtCols.some(c => c.name === 'is_focus_block')) db.exec("ALTER TABLE p2_calendar_events ADD COLUMN is_focus_block INTEGER NOT NULL DEFAULT 0");
    if (!calEvtCols.some(c => c.name === 'task_id')) db.exec("ALTER TABLE p2_calendar_events ADD COLUMN task_id TEXT");
    if (!calEvtCols.some(c => c.name === 'prep_minutes')) db.exec("ALTER TABLE p2_calendar_events ADD COLUMN prep_minutes INTEGER NOT NULL DEFAULT 0");
    if (!calEvtCols.some(c => c.name === 'cleanup_minutes')) db.exec("ALTER TABLE p2_calendar_events ADD COLUMN cleanup_minutes INTEGER NOT NULL DEFAULT 0");

    db.exec(`
      CREATE TABLE IF NOT EXISTS p2_calendar_sources (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        name TEXT NOT NULL,
        is_primary INTEGER NOT NULL DEFAULT 0,
        selected INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL,
        UNIQUE(provider, calendar_id)
      );
      CREATE INDEX IF NOT EXISTS idx_p2_calendar_sources_provider ON p2_calendar_sources(provider);
      CREATE INDEX IF NOT EXISTS idx_p2_calendar_events_focus ON p2_calendar_events(is_focus_block);
      CREATE INDEX IF NOT EXISTS idx_p2_calendar_events_task ON p2_calendar_events(task_id);
    `);

    const profCols = db.pragma('table_info(p2_protection_profiles)') as Array<{ name: string }>;
    if (!profCols.some(c => c.name === 'workspace_id')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN workspace_id TEXT");
    if (!profCols.some(c => c.name === 'focus_session_only')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN focus_session_only INTEGER NOT NULL DEFAULT 0");
    if (!profCols.some(c => c.name === 'strict_mode_enabled')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN strict_mode_enabled INTEGER NOT NULL DEFAULT 0");
    if (!profCols.some(c => c.name === 'strict_mode_acknowledged_at')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN strict_mode_acknowledged_at TEXT");
    if (!profCols.some(c => c.name === 'scheduled_windows_json')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN scheduled_windows_json TEXT NOT NULL DEFAULT '[]'");
    if (!profCols.some(c => c.name === 'active_until')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN active_until TEXT");
    if (!profCols.some(c => c.name === 'paused_until')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN paused_until TEXT");
    if (!profCols.some(c => c.name === 'emergency_override_until')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN emergency_override_until TEXT");
    if (!profCols.some(c => c.name === 'break_override_enabled')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN break_override_enabled INTEGER NOT NULL DEFAULT 1");
    if (!profCols.some(c => c.name === 'activation_source')) db.exec("ALTER TABLE p2_protection_profiles ADD COLUMN activation_source TEXT NOT NULL DEFAULT 'manual'");

    const protRuleCols = db.pragma('table_info(p2_protection_rules)') as Array<{ name: string }>;
    if (!protRuleCols.some(c => c.name === 'rule_type')) db.exec("ALTER TABLE p2_protection_rules ADD COLUMN rule_type TEXT NOT NULL DEFAULT 'blocklist'");
    if (!protRuleCols.some(c => c.name === 'reason')) db.exec("ALTER TABLE p2_protection_rules ADD COLUMN reason TEXT NOT NULL DEFAULT ''");
    if (!protRuleCols.some(c => c.name === 'updated_at')) db.exec("ALTER TABLE p2_protection_rules ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");

    const webExcCols = db.pragma('table_info(p2_website_exceptions)') as Array<{ name: string }>;
    if (!webExcCols.some(c => c.name === 'reason')) db.exec("ALTER TABLE p2_website_exceptions ADD COLUMN reason TEXT NOT NULL DEFAULT ''");

    this.db.prepare('INSERT OR IGNORE INTO p2_schema_migrations(version,applied_at) VALUES(?,?)').run(1,iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_schema_migrations(version,applied_at) VALUES(?,?)').run(2,iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_schema_migrations(version,applied_at) VALUES(?,?)').run(3,iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_schema_migrations(version,applied_at) VALUES(?,?)').run(4,iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_schema_migrations(version,applied_at) VALUES(?,?)').run(5,iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_config(key,value) VALUES(?,?)').run('browser_pairing_token', randomBytes(24).toString('hex'));
    this.db.prepare('INSERT OR IGNORE INTO p2_protection_profiles(id,name,mode,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run('gentle-default','Gentle protection','warn',0,iso(),iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_protection_profiles(id,name,mode,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run('deep-work','Deep Work','block-websites',0,iso(),iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_protection_profiles(id,name,mode,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run('study','Study','warn',0,iso(),iso());
    this.db.prepare('INSERT OR IGNORE INTO p2_protection_profiles(id,name,mode,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run('writing','Writing','block-websites',0,iso(),iso());
  }

  getState() {
    const count = (sql: string, ...args: unknown[]) => (this.db.prepare(sql).get(...args) as { n: number }).n;
    const browser = this.db.prepare(`SELECT COUNT(*) sessions,COALESCE(SUM(duration_seconds),0) seconds,
      COUNT(DISTINCT domain) domains FROM p2_browser_events WHERE started_at>=?`).get(new Date(Date.now()-86400000).toISOString()) as { sessions:number;seconds:number;domains:number };
    return {
      automations: this.db.prepare('SELECT * FROM p2_automations ORDER BY created_at DESC').all(),
      automationRuns: this.db.prepare('SELECT * FROM p2_automation_runs ORDER BY triggered_at DESC LIMIT 50').all(),
      routineJobs: this.db.prepare('SELECT * FROM p2_routine_jobs ORDER BY scheduled_for DESC LIMIT 50').all(),
      missedAutomationsSummary: this.getMissedRunsSummary(),
      automationDisclaimer: AUTOMATION_RUNTIME_DISCLAIMER,
      workspaceApps: this.db.prepare('SELECT * FROM p2_workspace_apps ORDER BY preset_id,launch_order,label').all(),
      websiteRules: this.db.prepare('SELECT * FROM p2_website_rules ORDER BY domain').all(),
      websiteExceptions: this.db.prepare('SELECT * FROM p2_website_exceptions WHERE expires_at>? ORDER BY expires_at').all(iso()),
      browserEvents: this.db.prepare("SELECT domain,category,COALESCE(browser, 'chrome') browser,SUM(duration_seconds) duration_seconds,COUNT(*) visits FROM p2_browser_events WHERE started_at>=? GROUP BY domain,category,browser ORDER BY duration_seconds DESC LIMIT 30").all(new Date(Date.now()-7*86400000).toISOString()),
      browserSummary: browser,
      browserPairingToken: (this.db.prepare("SELECT value FROM p2_config WHERE key='browser_pairing_token'").get() as {value:string}).value,
      protectionProfiles: this.db.prepare('SELECT * FROM p2_protection_profiles ORDER BY created_at').all(),
      protectionRules: this.db.prepare('SELECT * FROM p2_protection_rules ORDER BY created_at DESC').all(),
      protectionHistory: this.getProtectionHistory({ limit: 30 }),
      protectionState: this.getProtectionState(),
      calendarConnections: this.db.prepare('SELECT provider,client_id,tenant_id,account_email,display_name,expires_at,connected,last_sync_at,last_error,scopes_json FROM p2_calendar_connections ORDER BY provider').all(),
      calendarEvents: this.db.prepare('SELECT * FROM p2_calendar_events WHERE end_at>=? ORDER BY start_at LIMIT 100').all(iso()),
      calendarSources: this.db.prepare('SELECT * FROM p2_calendar_sources ORDER BY provider, is_primary DESC, name').all(),
      customizationProfiles: this.db.prepare('SELECT * FROM p2_customization_profiles ORDER BY name').all(),
      activeCustomization: this.getActiveCustomization(),
      dashboardLayout: this.getDashboardLayout(),
      customizationUndoAvailable: Boolean(this.db.prepare("SELECT 1 FROM p2_config WHERE key='previous_customization_id'").get()),
      totals: { automations:count('SELECT COUNT(*) n FROM p2_automations'), websiteRules:count('SELECT COUNT(*) n FROM p2_website_rules'), browserEvents:count('SELECT COUNT(*) n FROM p2_browser_events') }
    };
  }

  saveAutomation(input: P2AutomationInput) {
    const name = safeText(input.name, 80, 'automation name');
    const triggerType: P2TriggerType = input.triggerType ?? 'time';
    if (!['time','app_launch','workspace_started','workspace_launch','workspace_ended','focus_started','focus_paused','focus_completed','calendar_event_start','idle_return','task_created','task_completed','task_due','manual'].includes(triggerType)) {
      throw new Error('Invalid automation trigger type.');
    }
    const frequency: P2Frequency = input.frequency ?? 'weekdays';
    if (!['once','daily','weekdays','weekly','interval','monthly'].includes(frequency)) throw new Error('Invalid automation frequency.');
    const time = input.timeOfDay ?? '09:00'; if (!isTime(time)) throw new Error('Use a 24-hour time such as 09:30.');
    if (input.weekdays !== undefined && !Array.isArray(input.weekdays)) throw new Error('Weekdays must be an array.');
    const weekdays = [...new Set((input.weekdays ?? [1,2,3,4,5]).filter(day => Number.isInteger(day) && day>=0 && day<=6))];
    if (frequency==='weekly' && weekdays.length===0) throw new Error('Choose at least one weekday.');
    const interval = Math.max(15,Math.min(10080,Math.floor(input.intervalMinutes ?? 60)));
    const dayOfMonth = (input.dayOfMonth !== undefined && input.dayOfMonth !== null) ? Math.max(1, Math.min(31, Math.floor(input.dayOfMonth))) : null;
    const timezone = input.timezone && isValidIanaTimezone(input.timezone) ? input.timezone : 'UTC';
    const missedRunPolicy: P2MissedRunPolicy = input.missedRunPolicy ?? 'skip';

    if (input.conditions && !validateConditionDepth(input.conditions, 2)) {
      throw new Error('Condition builder nesting depth cannot exceed 2.');
    }

    const permissionGranted = input.permissionGranted !== undefined ? (input.permissionGranted ? 1 : 0) : (input.runWithoutAsking ? 1 : 0);
    const runWithoutAsking = input.runWithoutAsking !== undefined ? (input.runWithoutAsking ? 1 : 0) : permissionGranted;

    let steps: P2WorkflowStep[] = [];
    if (Array.isArray(input.steps) && input.steps.length > 0) {
      steps = input.steps.slice(0, 20).map((step, idx) => {
        const stepName = safeText(step.name || `Step ${idx + 1}`, 100, 'step name');
        this.validateAction(step.action);
        return {
          id: step.id || randomUUID(),
          name: stepName,
          action: step.action,
          condition: step.condition,
          timeoutSeconds: step.timeoutSeconds,
          retryLimit: typeof step.retryLimit === 'number' ? Math.max(0, Math.min(3, Math.floor(step.retryLimit))) : 0,
          retryBackoffSeconds: typeof step.retryBackoffSeconds === 'number' ? Math.max(1, Math.min(60, Math.floor(step.retryBackoffSeconds))) : 2
        };
      });
    } else if (input.action) {
      this.validateAction(input.action);
      steps = [{
        id: randomUUID(),
        name: input.action.type,
        action: input.action
      }];
    } else {
      throw new Error('Choose a supported automation action or configure workflow steps.');
    }

    const legacyAction = steps[0]?.action ?? { type: 'notify', message: '' };

    const hasExplicitPermissionChoice = input.runWithoutAsking !== undefined || input.permissionGranted !== undefined;
    if (!hasExplicitPermissionChoice && !permissionGranted) {
      for (const step of steps) {
        if (isHighRiskAction(step.action)) {
          throw new Error('Confirm permission before enabling an automatic focus or workspace action.');
        }
      }
    }

    if (input.enabled !== undefined) assertBoolean(input.enabled, 'Automation enabled');
    if (input.permissionGranted !== undefined) assertBoolean(input.permissionGranted, 'Automation permission');
    if (input.runWithoutAsking !== undefined) assertBoolean(input.runWithoutAsking, 'Run without asking');
    if (input.description !== undefined && typeof input.description !== 'string') throw new Error('Automation description must be text.');
    const id = input.id ?? randomUUID(), now = iso();
    const scheduledAt = (triggerType === 'time' && frequency === 'once') ? this.validateScheduledAt(input.scheduledAt) : null;
    const next = triggerType === 'time'
      ? (frequency === 'once'
          ? scheduledAt
          : calculateNextRunTime({ frequency, timeOfDay: time, weekdays, intervalMinutes: interval, dayOfMonth, timezone, fromDate: new Date() }))
      : null;

    this.db.prepare(`INSERT INTO p2_automations(
        id, name, description, enabled, frequency, time_of_day, scheduled_at,
        weekdays_json, interval_minutes, action_json, permission_granted, run_without_asking, next_run_at,
        trigger_type, trigger_config_json, steps_json, conditions_json, missed_run_policy,
        timezone, day_of_month, execution_state, active_run_id, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name, description=excluded.description, enabled=excluded.enabled,
        frequency=excluded.frequency, time_of_day=excluded.time_of_day, scheduled_at=excluded.scheduled_at,
        weekdays_json=excluded.weekdays_json, interval_minutes=excluded.interval_minutes,
        action_json=excluded.action_json, permission_granted=excluded.permission_granted,
        run_without_asking=excluded.run_without_asking,
        next_run_at=excluded.next_run_at, trigger_type=excluded.trigger_type,
        trigger_config_json=excluded.trigger_config_json, steps_json=excluded.steps_json,
        conditions_json=excluded.conditions_json, missed_run_policy=excluded.missed_run_policy,
        timezone=excluded.timezone, day_of_month=excluded.day_of_month, updated_at=excluded.updated_at`)
      .run(
        id, name, (input.description ?? '').slice(0, 500), input.enabled === false ? 0 : 1,
        frequency, time, scheduledAt, JSON.stringify(weekdays), interval, JSON.stringify(legacyAction),
        permissionGranted, runWithoutAsking, next, triggerType, JSON.stringify(input.triggerConfig ?? {}),
        JSON.stringify(steps), input.conditions ? JSON.stringify(input.conditions) : null,
        missedRunPolicy, timezone, dayOfMonth, 'idle', null, now, now
      );

    if (next) {
      this.scheduleRoutineJob(id, next);
    }

    return this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id);
  }

  private validateAction(action: P2WorkflowAction) {
    if (!action || !['notify','open_mission_board','focus','break','workspace','workspace_apps','task_create','task_select'].includes(action.type)) {
      throw new Error('Choose a supported automation action.');
    }
    if (action.type === 'notify') safeText(action.message, 300, 'notification message');
    if (action.type === 'focus' && (!Number.isInteger(action.plannedMinutes) || action.plannedMinutes < 5 || action.plannedMinutes > 240)) {
      throw new Error('Focus duration must be between 5 and 240 minutes.');
    }
    if (action.type === 'break' && (!Number.isInteger(action.plannedMinutes) || action.plannedMinutes < 1 || action.plannedMinutes > 60)) {
      throw new Error('Break duration must be between 1 and 60 minutes.');
    }
    if (action.type === 'workspace') safeText(action.presetId, 100, 'workspace preset');
    if (action.type === 'workspace_apps') safeText(action.presetId, 100, 'workspace preset');
    if (action.type === 'task_create') safeText(action.taskTitle, 160, 'task title');
  }

  deleteAutomation(id:string) {
    this.db.prepare('DELETE FROM p2_routine_jobs WHERE routine_id=?').run(id);
    this.db.prepare('DELETE FROM p2_automation_runs WHERE automation_id=?').run(id);
    this.db.prepare('DELETE FROM p2_automations WHERE id=?').run(id);
  }

  setAutomationEnabled(id:string, enabled:boolean) {
    assertBoolean(enabled,'Automation enabled');
    const row = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if(!row) throw new Error('Automation not found.');
    const triggerType = String(row.trigger_type ?? 'time');
    let next: string | null = null;
    if (enabled && triggerType === 'time') {
      const frequency = String(row.frequency) as P2Frequency;
      if (frequency === 'once') {
        next = this.validateScheduledAt(row.scheduled_at ? String(row.scheduled_at) : undefined);
      } else {
        next = calculateNextRunTime({
          frequency,
          timeOfDay: String(row.time_of_day ?? '09:00'),
          weekdays: json(String(row.weekdays_json ?? '[]'), [1, 2, 3, 4, 5]),
          intervalMinutes: Number(row.interval_minutes ?? 60),
          dayOfMonth: row.day_of_month ? Number(row.day_of_month) : null,
          timezone: String(row.timezone ?? 'UTC'),
          fromDate: new Date()
        });
      }
    }
    this.db.prepare('UPDATE p2_automations SET enabled=?,next_run_at=?,updated_at=? WHERE id=?').run(enabled?1:0, next, iso(), id);
  }

  duplicateAutomation(id: string) {
    const row = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!row) throw new Error('Automation not found.');
    const newId = randomUUID(), now = iso();
    const newName = safeText(`${String(row.name)} (Copy)`.slice(0, 80), 80, 'automation name');
    const triggerType = String(row.trigger_type ?? 'time') as P2TriggerType;
    const frequency = String(row.frequency ?? 'weekdays') as P2Frequency;
    const time = String(row.time_of_day ?? '09:00');
    const weekdays = json(String(row.weekdays_json ?? '[]'), [1, 2, 3, 4, 5]);
    const interval = Number(row.interval_minutes ?? 60);
    const dayOfMonth = row.day_of_month ? Number(row.day_of_month) : null;
    const timezone = String(row.timezone ?? 'UTC');
    const next = triggerType === 'time'
      ? (frequency === 'once'
          ? (row.scheduled_at ? String(row.scheduled_at) : null)
          : calculateNextRunTime({ frequency, timeOfDay: time, weekdays, intervalMinutes: interval, dayOfMonth, timezone, fromDate: new Date() }))
      : null;

    const runWithoutAsking = Number(row.run_without_asking ?? row.permission_granted ?? 0);
    this.db.prepare(`INSERT INTO p2_automations(
      id, name, description, enabled, frequency, time_of_day, scheduled_at,
      weekdays_json, interval_minutes, action_json, permission_granted, run_without_asking, next_run_at,
      trigger_type, trigger_config_json, steps_json, conditions_json, missed_run_policy,
      timezone, day_of_month, execution_state, active_run_id, created_at, updated_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      newId, newName, String(row.description ?? ''), Number(row.enabled ?? 1),
      frequency, time, row.scheduled_at ? String(row.scheduled_at) : null,
      String(row.weekdays_json ?? '[]'), interval, String(row.action_json ?? '{}'),
      runWithoutAsking, runWithoutAsking, next, triggerType,
      String(row.trigger_config_json ?? '{}'), row.steps_json ? String(row.steps_json) : null,
      row.conditions_json ? String(row.conditions_json) : null,
      String(row.missed_run_policy ?? 'skip'), timezone, dayOfMonth, 'idle', null, now, now
    );
    return this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(newId);
  }

  previewNextRuns(id: string, count = 5): string[] {
    const row = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!row || String(row.trigger_type) !== 'time') return [];
    const results: string[] = [];
    let from = new Date();
    for (let i = 0; i < count; i++) {
      const next = calculateNextRunTime({
        frequency: String(row.frequency) as P2Frequency,
        timeOfDay: String(row.time_of_day ?? '09:00'),
        weekdays: json(String(row.weekdays_json ?? '[]'), [1, 2, 3, 4, 5]),
        intervalMinutes: Number(row.interval_minutes ?? 60),
        dayOfMonth: row.day_of_month ? Number(row.day_of_month) : null,
        scheduledAt: row.scheduled_at ? String(row.scheduled_at) : null,
        timezone: String(row.timezone ?? 'UTC'),
        fromDate: from
      });
      if (!next) break;
      results.push(next);
      from = new Date(new Date(next).getTime() + 1000);
      if (String(row.frequency) === 'once') break;
    }
    return results;
  }

  pauseAutomation(id: string) {
    const item = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!item) throw new Error('Automation not found.');
    this.db.prepare("UPDATE p2_automations SET execution_state='paused', updated_at=? WHERE id=?").run(iso(), id);
    if (item.active_run_id) {
      this.db.prepare("UPDATE p2_automation_runs SET status='paused' WHERE id=?").run(String(item.active_run_id));
    }
  }

  async resumeAutomation(id: string) {
    const item = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!item) throw new Error('Automation not found.');
    if (String(item.execution_state) !== 'paused') throw new Error('Automation is not currently paused.');
    this.db.prepare("UPDATE p2_automations SET execution_state='running', updated_at=? WHERE id=?").run(iso(), id);
    const runId = String(item.active_run_id);
    if (runId) {
      this.db.prepare("UPDATE p2_automation_runs SET status='running' WHERE id=?").run(runId);
      await this.runWorkflowSteps(id, runId, item);
    }
  }

  cancelAutomation(id: string) {
    const item = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!item) throw new Error('Automation not found.');
    this.db.prepare("UPDATE p2_automations SET execution_state='idle', active_run_id=NULL, updated_at=? WHERE id=?").run(iso(), id);
    if (item.active_run_id) {
      this.db.prepare("UPDATE p2_automation_runs SET status='cancelled', completed_at=? WHERE id=?").run(iso(), String(item.active_run_id));
    }
  }

  async triggerManualAutomation(id: string) {
    const item = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!item) throw new Error('Automation not found.');
    const runId = randomUUID();
    const triggered = iso();
    const executionKey = generateExecutionKey(id, 'manual', String(Date.now()));

    this.db.prepare('INSERT INTO p2_automation_runs(id, automation_id, trigger_type, execution_key, status, triggered_at) VALUES(?,?,?,?,?,?)')
      .run(runId, id, 'manual', executionKey, 'running', triggered);
    this.db.prepare('UPDATE p2_automations SET execution_state=?, active_run_id=?, updated_at=? WHERE id=?')
      .run('running', runId, triggered, id);

    await this.runWorkflowSteps(id, runId, item);
    return this.db.prepare('SELECT * FROM p2_automation_runs WHERE id=?').get(runId);
  }

  async triggerEventAutomations(triggerType: P2TriggerType, eventData?: Record<string, unknown>) {
    const automations = this.db.prepare(`
      SELECT * FROM p2_automations
      WHERE enabled=1 AND trigger_type=?
    `).all(triggerType) as Array<Record<string, unknown>>;

    for (const item of automations) {
      const automationId = String(item.id);
      if (item.trigger_config_json) {
        const config = json<Record<string, unknown>>(String(item.trigger_config_json), {});
        if (config.presetId && eventData?.presetId && config.presetId !== eventData.presetId) continue;
      }

      const executionKey = generateExecutionKey(automationId, triggerType, String(eventData?.id || Date.now()));
      const runId = randomUUID();
      const triggered = iso();

      const claim = this.db.transaction(() => {
        const existingRun = this.db.prepare('SELECT id FROM p2_automation_runs WHERE execution_key=?').get(executionKey);
        if (existingRun) return false;
        this.db.prepare('INSERT INTO p2_automation_runs(id, automation_id, trigger_type, execution_key, status, triggered_at) VALUES(?,?,?,?,?,?)')
          .run(runId, automationId, triggerType, executionKey, 'running', triggered);
        this.db.prepare('UPDATE p2_automations SET execution_state=?, active_run_id=?, updated_at=? WHERE id=?')
          .run('running', runId, triggered, automationId);
        return true;
      });

      if (!claim()) continue;

      try {
        await this.runWorkflowSteps(automationId, runId, item);
      } catch (err) {
        const errorMsg = sanitizeErrorMessage(err);
        this.db.prepare('UPDATE p2_automation_runs SET status=?, completed_at=?, error=? WHERE id=?').run('failed', iso(), errorMsg, runId);
        this.db.prepare('UPDATE p2_automations SET execution_state=?, active_run_id=?, updated_at=? WHERE id=?').run('idle', null, iso(), automationId);
      }
    }
  }

  private validateScheduledAt(value?:string){
    if(!value)throw new Error('Choose a date and time for this one-time automation.');
    const parsed=new Date(value);
    if(!Number.isFinite(parsed.getTime())||parsed.getTime()<=Date.now())throw new Error('Choose a future date and time for this one-time automation.');
    return parsed.toISOString();
  }

  private async getContext(): Promise<P2ConditionContext> {
    if (this.contextProvider) {
      try {
        return await this.contextProvider();
      } catch (e) {
        console.warn('Custom context provider threw:', e);
      }
    }
    const activeFocus = this.db.prepare("SELECT * FROM focus_sessions WHERE status IN ('running','paused') ORDER BY started_at DESC LIMIT 1").get() as { id: string; status: string; task_id?: string | null; workspace_run_id: string | null } | undefined;
    const focusState = activeFocus ? (activeFocus.status === 'paused' ? 'paused' : 'running') : 'none';
    let activePresetId: string | null = null;
    let isWsRunning = false;
    if (activeFocus?.workspace_run_id) {
      const wsRun = this.db.prepare('SELECT preset_id, status FROM workspace_runs WHERE id=?').get(activeFocus.workspace_run_id) as { preset_id: string | null; status: string } | undefined;
      if (wsRun) {
        activePresetId = wsRun.preset_id;
        isWsRunning = wsRun.status === 'running';
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    const dueCount = (this.db.prepare("SELECT COUNT(*) n FROM tasks WHERE due_at IS NOT NULL AND due_at LIKE ? AND status!='completed'").get(`${today}%`) as { n: number } | undefined)?.n ?? 0;
    const unfinishedMissions = (this.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status!='completed'").get() as { n: number } | undefined)?.n ?? 0;

    let energyLevel: number | null = null;
    try {
      const checkin = this.db.prepare("SELECT energy FROM mood_checkins ORDER BY created_at DESC LIMIT 1").get() as { energy?: number } | undefined;
      if (checkin && typeof checkin.energy === 'number') {
        energyLevel = checkin.energy;
      }
    } catch {}

    let activeProjectId: string | null = null;
    try {
      if (activeFocus?.task_id) {
        const taskRow = this.db.prepare("SELECT project_id FROM tasks WHERE id=?").get(activeFocus.task_id) as { project_id?: string } | undefined;
        if (taskRow?.project_id) activeProjectId = taskRow.project_id;
      }
    } catch {}

    let calendarBusy = false;
    try {
      const nowIso = new Date().toISOString();
      const busy = this.db.prepare("SELECT id FROM p2_calendar_events WHERE start_at <= ? AND end_at >= ? LIMIT 1").get(nowIso, nowIso);
      calendarBusy = Boolean(busy);
    } catch {}

    return {
      currentTime: new Date(),
      timezone: 'UTC',
      focusState,
      activeWorkspacePresetId: activePresetId,
      isWorkspaceRunning: isWsRunning,
      taskState: {
        hasDueTasksToday: dueCount > 0,
        hasUnfinishedMissions: unfinishedMissions > 0,
        primaryTaskCompleted: false
      },
      energyLevel,
      activeProjectId,
      calendarBusy,
      trackingEnabled: true
    };
  }

  private async executeAction(action: P2WorkflowAction, stepName: string): Promise<string> {
    if (this.actionExecutor) {
      return this.actionExecutor(action, stepName);
    }
    if (action.type === 'notify') {
      return `Notification delivered: ${action.message}`;
    }
    if (action.type === 'open_mission_board') {
      return 'Mission board opened.';
    }
    if (action.type === 'focus') {
      return `Focus session started: ${action.taskTitle} (${action.plannedMinutes} min)`;
    }
    if (action.type === 'break') {
      return `Break started: ${action.plannedMinutes} min`;
    }
    if (action.type === 'workspace') {
      return `Workspace launched: ${action.presetId}`;
    }
    if (action.type === 'workspace_apps') {
      const apps = await this.launchWorkspaceApps(action.presetId).catch(() => []);
      return `Workspace applications launched (${apps.length} items)`;
    }
    if (action.type === 'task_create') {
      const id = randomUUID(), now = iso();
      this.db.prepare(`INSERT INTO tasks(id, title, description, priority, estimated_minutes, status, created_at) VALUES(?,?,?,?,?,?,?)`)
        .run(id, action.taskTitle, '', action.priority ?? 'medium', action.estimatedMinutes ?? null, 'todo', now);
      return `Task created: ${action.taskTitle}`;
    }
    if (action.type === 'task_select') {
      return `Task selected: ${action.taskId ?? 'primary'}`;
    }
    return 'Action completed.';
  }

  scheduleRoutineJob(routineId: string, scheduledFor: string): P2RoutineJob {
    const jobId = randomUUID();
    const idempotencyKey = `${routineId}:${scheduledFor}`;
    const now = iso();
    this.db.prepare(`
      INSERT OR IGNORE INTO p2_routine_jobs(
        job_id, routine_id, scheduled_for, status, attempts, result, error, idempotency_key, created_at, updated_at
      ) VALUES(?, ?, ?, 'pending', 0, '', '', ?, ?, ?)
    `).run(jobId, routineId, scheduledFor, idempotencyKey, now, now);
    return this.db.prepare('SELECT * FROM p2_routine_jobs WHERE idempotency_key=?').get(idempotencyKey) as P2RoutineJob;
  }

  claimRoutineJob(jobId: string, claimToken: string, nowIso: string = iso()): boolean {
    const staleThreshold = new Date(new Date(nowIso).getTime() - 2 * 60_000).toISOString();
    const info = this.db.prepare(`
      UPDATE p2_routine_jobs
      SET claimed_at = ?, claim_token = ?, status = 'claimed', attempts = attempts + 1, updated_at = ?
      WHERE job_id = ? AND (status = 'pending' OR (status = 'claimed' AND claimed_at < ?))
    `).run(nowIso, claimToken, nowIso, jobId, staleThreshold);
    return info.changes > 0;
  }

  async confirmAutomationStep(runId: string, approved: boolean): Promise<Record<string, unknown>> {
    const run = this.db.prepare('SELECT * FROM p2_automation_runs WHERE id=?').get(runId) as Record<string, unknown> | undefined;
    if (!run) throw new Error('Automation run not found.');
    const automation = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(String(run.automation_id)) as Record<string, unknown> | undefined;
    if (!automation) throw new Error('Automation not found.');

    const timeline = json<P2StepTimelineItem[]>(String(run.steps_timeline_json ?? '[]'), []);
    const stepIndex = Number(run.current_step_index ?? 0);
    const steps = json<P2WorkflowStep[]>(String(automation.steps_json ?? '[]'), []);
    const currentStep = steps[stepIndex];

    if (!approved) {
      if (timeline[stepIndex]) {
        timeline[stepIndex]!.status = 'skipped';
        timeline[stepIndex]!.result = 'User dismissed confirmation toast.';
      }
      this.db.prepare("UPDATE p2_automation_runs SET status='completed', completed_at=?, result='Confirmation dismissed by user.', steps_timeline_json=? WHERE id=?")
        .run(iso(), JSON.stringify(timeline), runId);
      this.db.prepare("UPDATE p2_routine_jobs SET status='skipped', result='User dismissed confirmation toast.', updated_at=? WHERE routine_id=? AND status='awaiting_confirmation'")
        .run(iso(), String(automation.id));
      return this.db.prepare('SELECT * FROM p2_automation_runs WHERE id=?').get(runId) as Record<string, unknown>;
    }

    if (currentStep) {
      timeline[stepIndex]!.status = 'running';
      timeline[stepIndex]!.startedAt = iso();
      const result = await this.executeAction(currentStep.action, currentStep.name);
      timeline[stepIndex]!.status = 'completed';
      timeline[stepIndex]!.completedAt = iso();
      timeline[stepIndex]!.result = result;
    }

    this.db.prepare("UPDATE p2_automation_runs SET status='completed', completed_at=?, result='Confirmed and executed by user.', steps_timeline_json=? WHERE id=?")
      .run(iso(), JSON.stringify(timeline), runId);
    this.db.prepare("UPDATE p2_routine_jobs SET status='completed', result='Confirmed and executed by user.', updated_at=? WHERE routine_id=? AND status='awaiting_confirmation'")
      .run(iso(), String(automation.id));
    return this.db.prepare('SELECT * FROM p2_automation_runs WHERE id=?').get(runId) as Record<string, unknown>;
  }

  getMissedRunsSummary(): P2MissedRunItem[] {
    const rows = this.db.prepare(`
      SELECT j.*, a.name as routine_name, a.action_json, a.steps_json, a.missed_run_policy
      FROM p2_routine_jobs j
      JOIN p2_automations a ON j.routine_id = a.id
      WHERE j.status = 'missed_while_closed'
      ORDER BY j.scheduled_for DESC
    `).all() as Array<Record<string, unknown>>;

    return rows.map(r => {
      let actions: P2WorkflowAction[] = [];
      if (r.steps_json) {
        const steps = json<P2WorkflowStep[]>(String(r.steps_json), []);
        actions = steps.map(s => s.action);
      }
      if (!actions.length && r.action_json) {
        actions = [json<P2WorkflowAction>(String(r.action_json), { type: 'notify', message: '' })];
      }
      return {
        jobId: String(r.job_id),
        routineId: String(r.routine_id),
        routineName: String(r.routine_name),
        scheduledFor: String(r.scheduled_for),
        missedAt: String(r.updated_at),
        policy: (r.missed_run_policy ?? 'ask') as P2MissedRunPolicy,
        actions
      };
    });
  }

  async resolveMissedRun(jobId: string, action: 'run_now' | 'skip'): Promise<{ resolved: boolean; message: string }> {
    const job = this.db.prepare('SELECT * FROM p2_routine_jobs WHERE job_id=?').get(jobId) as Record<string, unknown> | undefined;
    if (!job) throw new Error('Job not found.');
    if (job.status !== 'missed_while_closed') {
      return { resolved: false, message: `Job is in status '${job.status}', not missed_while_closed.` };
    }

    const nowIso = iso();
    if (action === 'skip') {
      this.db.prepare("UPDATE p2_routine_jobs SET status='skipped', result='User chose to skip missed run.', updated_at=? WHERE job_id=?")
        .run(nowIso, jobId);
      return { resolved: true, message: 'Missed routine run skipped.' };
    }

    const automation = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(String(job.routine_id)) as Record<string, unknown> | undefined;
    if (!automation) throw new Error('Routine not found.');

    this.db.prepare("UPDATE p2_routine_jobs SET status='running', updated_at=? WHERE job_id=?").run(nowIso, jobId);
    const runId = randomUUID();
    this.db.prepare('INSERT INTO p2_automation_runs(id, automation_id, trigger_type, execution_key, status, triggered_at) VALUES(?,?,?,?,?,?)')
      .run(runId, String(job.routine_id), 'manual', `missed_catchup:${jobId}`, 'running', nowIso);
    this.db.prepare("UPDATE p2_automations SET execution_state='running', active_run_id=?, updated_at=? WHERE id=?")
      .run(runId, nowIso, String(job.routine_id));

    try {
      await this.runWorkflowSteps(String(job.routine_id), runId, automation);
      this.db.prepare("UPDATE p2_routine_jobs SET status='completed', result='Ran catch-up per user request.', updated_at=? WHERE job_id=?")
        .run(iso(), jobId);
      return { resolved: true, message: 'Missed routine executed successfully.' };
    } catch (err) {
      const errorMsg = sanitizeErrorMessage(err);
      this.db.prepare("UPDATE p2_routine_jobs SET status='failed', error=?, updated_at=? WHERE job_id=?")
        .run(errorMsg, iso(), jobId);
      throw err;
    }
  }

  async testAutomation(id: string): Promise<P2AutomationDryRunResult> {
    const automation = this.db.prepare('SELECT * FROM p2_automations WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!automation) throw new Error('Automation not found.');

    const context = await this.getContext();
    const conditions = automation.conditions_json
      ? json<P2Condition>(String(automation.conditions_json), undefined as any)
      : undefined;

    const conditionDetails: Array<{ conditionType: string; met: boolean; reason: string }> = [];
    let conditionsMet = true;

    if (conditions) {
      conditionsMet = evaluateCondition(conditions, context);
      if ('type' in conditions) {
        conditionDetails.push({
          conditionType: conditions.type,
          met: conditionsMet,
          reason: conditionsMet ? 'Condition criteria satisfied' : 'Condition criteria not currently satisfied'
        });
      } else if ('operator' in conditions && Array.isArray(conditions.conditions)) {
        for (const c of conditions.conditions) {
          const met = evaluateCondition(c, context);
          conditionDetails.push({
            conditionType: 'type' in c ? c.type : 'compound',
            met,
            reason: met ? 'Sub-condition satisfied' : 'Sub-condition not satisfied'
          });
        }
      }
    }

    let steps: P2WorkflowStep[] = [];
    if (automation.steps_json) {
      steps = json<P2WorkflowStep[]>(String(automation.steps_json), []);
    }
    if (!steps.length && automation.action_json) {
      const act = json<P2WorkflowAction>(String(automation.action_json), { type: 'notify', message: '' });
      steps = [{ id: 'step-1', name: act.type, action: act }];
    }

    const runWithoutAsking = Boolean(automation.run_without_asking || automation.permission_granted);

    const stepsPreview = steps.map(s => {
      const requiresConf = isHighRiskAction(s.action) && !runWithoutAsking;
      let willExec = conditionsMet;
      let skipReason: string | undefined;

      if (!conditionsMet) {
        skipReason = 'Routine condition not met.';
      } else if (s.condition && !evaluateCondition(s.condition, context)) {
        willExec = false;
        skipReason = 'Step condition not met.';
      }

      let summary = '';
      switch (s.action.type) {
        case 'notify':
          summary = `Send notification: "${s.action.message}"`;
          break;
        case 'open_mission_board':
          summary = 'Open mission board';
          break;
        case 'focus':
          summary = `Start ${s.action.plannedMinutes}m focus on "${s.action.taskTitle}"`;
          break;
        case 'break':
          summary = `Start ${s.action.plannedMinutes}m break`;
          break;
        case 'workspace':
          summary = `Launch workspace preset: "${s.action.presetId}"`;
          break;
        case 'workspace_apps':
          summary = `Launch workspace apps for preset: "${s.action.presetId}"`;
          break;
        case 'task_create':
          summary = `Create task: "${s.action.taskTitle}"`;
          break;
        case 'task_select':
          summary = `Select task: "${s.action.taskId ?? 'primary'}"`;
          break;
        default:
          summary = 'Execute action';
      }

      return {
        stepId: s.id,
        name: s.name,
        actionType: s.action.type,
        summary,
        requiresConfirmation: requiresConf,
        willExecute: willExec,
        skipReason
      };
    });

    return {
      routineId: id,
      routineName: String(automation.name),
      wouldRun: conditionsMet && stepsPreview.some(s => s.willExecute),
      conditionsMet,
      conditionDetails,
      stepsPreview,
      nextScheduledRun: automation.next_run_at ? String(automation.next_run_at) : null,
      runtimeNotice: AUTOMATION_RUNTIME_DISCLAIMER
    };
  }

  private async runWorkflowSteps(automationId: string, runId: string, automationRow: Record<string, unknown>) {
    let steps: P2WorkflowStep[] = [];
    if (automationRow.steps_json) {
      steps = json<P2WorkflowStep[]>(String(automationRow.steps_json), []);
    }
    if (!steps.length && automationRow.action_json) {
      const action = json<P2WorkflowAction>(String(automationRow.action_json), { type: 'notify', message: '' });
      steps = [{ id: randomUUID(), name: action.type, action }];
    }

    const conditions = automationRow.conditions_json
      ? json<P2Condition>(String(automationRow.conditions_json), undefined as any)
      : undefined;

    const context = await this.getContext();

    if (conditions && !evaluateCondition(conditions, context)) {
      this.db.prepare("UPDATE p2_automation_runs SET status='completed', completed_at=?, result=? WHERE id=?")
        .run(iso(), 'Condition not met; routine skipped.', runId);
      this.db.prepare("UPDATE p2_automations SET execution_state='idle', active_run_id=NULL, updated_at=? WHERE id=?")
        .run(iso(), automationId);
      return;
    }

    const currentRun = this.db.prepare('SELECT current_step_index, steps_timeline_json FROM p2_automation_runs WHERE id=?').get(runId) as { current_step_index: number; steps_timeline_json: string } | undefined;
    const startIndex = currentRun ? currentRun.current_step_index : 0;
    let timeline: P2StepTimelineItem[] = currentRun ? json<P2StepTimelineItem[]>(currentRun.steps_timeline_json, []) : [];

    if (!timeline.length) {
      timeline = steps.map(s => ({
        stepId: s.id,
        name: s.name,
        status: 'pending'
      }));
    }

    const permissionGranted = Boolean(Number(automationRow.permission_granted ?? 0));
    const runWithoutAsking = Boolean(Number(automationRow.run_without_asking ?? 0));

    for (let i = startIndex; i < steps.length; i++) {
      const liveAutomation = this.db.prepare('SELECT execution_state FROM p2_automations WHERE id=?').get(automationId) as { execution_state: string } | undefined;
      if (liveAutomation?.execution_state === 'paused') {
        this.db.prepare("UPDATE p2_automation_runs SET status='paused', current_step_index=?, steps_timeline_json=? WHERE id=?")
          .run(i, JSON.stringify(timeline), runId);
        return;
      }
      const liveRun = this.db.prepare('SELECT status FROM p2_automation_runs WHERE id=?').get(runId) as { status: string } | undefined;
      if (liveAutomation?.execution_state === 'cancelled' || liveRun?.status === 'cancelled') {
        this.db.prepare("UPDATE p2_automation_runs SET status='cancelled', completed_at=?, steps_timeline_json=? WHERE id=?")
          .run(iso(), JSON.stringify(timeline), runId);
        return;
      }

      const step = steps[i];
      if (!step) continue;

      if (!timeline[i]) {
        timeline[i] = { stepId: step.id, name: step.name, status: 'pending' };
      }

      if (step.condition && !evaluateCondition(step.condition, context)) {
        timeline[i]!.status = 'skipped';
        timeline[i]!.result = 'Step condition not met.';
        this.db.prepare('UPDATE p2_automation_runs SET steps_timeline_json=?, current_step_index=? WHERE id=?')
          .run(JSON.stringify(timeline), i + 1, runId);
        continue;
      }

      const highRisk = isHighRiskAction(step.action);
      if (highRisk) {
        if (automationRow.trigger_type === 'manual') {
          if (!permissionGranted) {
            timeline[i]!.status = 'failed';
            timeline[i]!.error = 'Action permission has not been granted or was revoked.';
            this.db.prepare("UPDATE p2_automation_runs SET status='failed', completed_at=?, error=?, steps_timeline_json=? WHERE id=?")
              .run(iso(), 'Automation permission has not been granted.', JSON.stringify(timeline), runId);
            this.db.prepare("UPDATE p2_automations SET execution_state='idle', active_run_id=NULL, updated_at=? WHERE id=?")
              .run(iso(), automationId);
            throw new Error('Automation permission has not been granted.');
          }
        } else if (!runWithoutAsking) {
          // Scheduled / conditional execution: requires confirmation toast
          timeline[i]!.status = 'awaiting_confirmation';
          timeline[i]!.requiresConfirmation = true;
          timeline[i]!.result = `Confirmation toast required for ${step.name || step.action.type}.`;
          this.db.prepare("UPDATE p2_automation_runs SET status='awaiting_confirmation', steps_timeline_json=?, current_step_index=? WHERE id=?")
            .run(JSON.stringify(timeline), i, runId);
          this.db.prepare("UPDATE p2_automations SET execution_state='idle', active_run_id=NULL, updated_at=? WHERE id=?")
            .run(iso(), automationId);
          this.db.prepare("UPDATE p2_routine_jobs SET status='awaiting_confirmation', result=?, updated_at=? WHERE routine_id=? AND status='running'")
            .run(`Waiting for confirmation toast approval for ${step.name || step.action.type}`, iso(), automationId);
          return;
        }
      }

      timeline[i]!.status = 'running';
      timeline[i]!.startedAt = iso();
      this.db.prepare('UPDATE p2_automation_runs SET steps_timeline_json=?, current_step_index=? WHERE id=?')
        .run(JSON.stringify(timeline), i, runId);

      const retryLimit = step.retryLimit ?? 0;
      let attempt = 0;
      let success = false;
      let stepResult = '';
      let stepError = '';

      while (attempt <= retryLimit && !success) {
        try {
          stepResult = await this.executeAction(step.action, step.name);
          success = true;
        } catch (err) {
          stepError = sanitizeErrorMessage(err);
          attempt++;
          timeline[i]!.retryCount = attempt;
          if (attempt <= retryLimit) {
            const backoff = Math.min(60, (step.retryBackoffSeconds ?? 2) * attempt);
            await new Promise(r => setTimeout(r, Math.min(30, backoff * 1000)));
          }
        }
      }

      if (success) {
        timeline[i]!.status = 'completed';
        timeline[i]!.completedAt = iso();
        timeline[i]!.result = stepResult;
        this.db.prepare('UPDATE p2_automation_runs SET steps_timeline_json=?, current_step_index=? WHERE id=?')
          .run(JSON.stringify(timeline), i + 1, runId);
      } else {
        timeline[i]!.status = 'failed';
        timeline[i]!.completedAt = iso();
        timeline[i]!.error = stepError;
        this.db.prepare("UPDATE p2_automation_runs SET status='failed', completed_at=?, error=?, steps_timeline_json=? WHERE id=?")
          .run(iso(), stepError, JSON.stringify(timeline), runId);
        this.db.prepare("UPDATE p2_automations SET execution_state='idle', active_run_id=NULL, updated_at=? WHERE id=?")
          .run(iso(), automationId);
        return;
      }
    }

    const completedResults = timeline.filter(t => t.status === 'completed').map(t => t.result).filter(Boolean).join('; ') || 'Routine completed successfully.';
    this.db.prepare("UPDATE p2_automation_runs SET status='completed', completed_at=?, result=?, steps_timeline_json=? WHERE id=?")
      .run(iso(), completedResults, JSON.stringify(timeline), runId);
    this.db.prepare("UPDATE p2_automations SET execution_state='idle', active_run_id=NULL, last_run_at=?, updated_at=? WHERE id=?")
      .run(iso(), iso(), automationId);
  }

  async runDueAutomations(execute?: (action: AutomationAction) => Promise<string>, now: Date = new Date()) {
    if (execute) {
      this.setActionExecutor(async action => {
        return execute(action as AutomationAction);
      });
    }

    const due = this.db.prepare(`
      SELECT * FROM p2_automations
      WHERE enabled=1 AND trigger_type='time' AND next_run_at IS NOT NULL AND next_run_at<=?
      ORDER BY next_run_at
    `).all(now.toISOString()) as Array<Record<string, unknown>>;

    let executedCount = 0;
    for (const item of due) {
      const automationId = String(item.id);
      const scheduledAt = String(item.next_run_at);
      const policy = (item.missed_run_policy ?? 'skip') as P2MissedRunPolicy;
      const idempotencyKey = `${automationId}:${scheduledAt}`;
      const nowIso = now.toISOString();

      const existingJob = this.scheduleRoutineJob(automationId, scheduledAt);
      const effectiveJobId = existingJob.job_id;

      const decision = calculateMissedRunDecision(scheduledAt, policy, now);
      const frequency = String(item.frequency) as P2Frequency;
      const next = frequency === 'once' ? null : calculateNextRunTime({
        frequency,
        timeOfDay: String(item.time_of_day ?? '09:00'),
        weekdays: json(String(item.weekdays_json ?? '[]'), [1, 2, 3, 4, 5]),
        intervalMinutes: Number(item.interval_minutes ?? 60),
        dayOfMonth: item.day_of_month ? Number(item.day_of_month) : null,
        timezone: String(item.timezone ?? 'UTC'),
        fromDate: now
      });

      if (decision.isMissed && !decision.shouldRun) {
        this.db.prepare('UPDATE p2_automations SET next_run_at=?, updated_at=? WHERE id=?').run(next, nowIso, automationId);

        if (policy === 'ask') {
          this.db.prepare("UPDATE p2_routine_jobs SET status='missed_while_closed', result=?, updated_at=? WHERE job_id=?")
            .run('Missed while CaughtYouSlacking was closed. Awaiting user resolution.', nowIso, effectiveJobId);
        } else {
          this.db.prepare("UPDATE p2_routine_jobs SET status='skipped', result=?, updated_at=? WHERE job_id=?")
            .run('Missed schedule skipped per policy.', nowIso, effectiveJobId);
          const skipRunId = randomUUID();
          this.db.prepare('INSERT OR IGNORE INTO p2_automation_runs(id, automation_id, trigger_type, execution_key, status, triggered_at, completed_at, result) VALUES(?,?,?,?,?,?,?,?)')
            .run(skipRunId, automationId, 'time', idempotencyKey, 'completed', nowIso, nowIso, 'Missed schedule skipped per policy.');
        }
        continue;
      }

      // Transactional compare-and-set claim on durable job table
      const claimToken = randomBytes(16).toString('hex');
      const claimed = this.claimRoutineJob(effectiveJobId, claimToken, nowIso);
      if (!claimed) {
        continue;
      }

      const runId = randomUUID();
      const claimAutomation = this.db.transaction(() => {
        const current = this.db.prepare('SELECT id FROM p2_automations WHERE id=? AND enabled=1 AND next_run_at IS NOT NULL AND next_run_at<=?').get(automationId, nowIso);
        if (!current) return false;
        const existingRun = this.db.prepare('SELECT id FROM p2_automation_runs WHERE execution_key=?').get(idempotencyKey);
        if (existingRun) return false;

        this.db.prepare("UPDATE p2_routine_jobs SET status='running', updated_at=? WHERE job_id=?").run(nowIso, effectiveJobId);
        this.db.prepare('INSERT INTO p2_automation_runs(id, automation_id, trigger_type, execution_key, status, triggered_at) VALUES(?,?,?,?,?,?)')
          .run(runId, automationId, 'time', idempotencyKey, 'running', nowIso);
        this.db.prepare('UPDATE p2_automations SET last_run_at=?, next_run_at=?, enabled=?, execution_state=?, active_run_id=?, updated_at=? WHERE id=?')
          .run(nowIso, next, next ? 1 : 0, 'running', runId, nowIso, automationId);
        return true;
      });

      if (!claimAutomation()) {
        continue;
      }

      try {
        await this.runWorkflowSteps(automationId, runId, item);
        executedCount++;
        this.db.prepare("UPDATE p2_routine_jobs SET status='completed', result=?, updated_at=? WHERE job_id=?")
          .run('Executed successfully', iso(), effectiveJobId);
      } catch (err) {
        const errorMsg = sanitizeErrorMessage(err);
        this.db.prepare("UPDATE p2_routine_jobs SET status='failed', error=?, updated_at=? WHERE job_id=?")
          .run(errorMsg, iso(), effectiveJobId);
        this.db.prepare('UPDATE p2_automation_runs SET status=?, completed_at=?, error=? WHERE id=?').run('failed', iso(), errorMsg, runId);
        this.db.prepare('UPDATE p2_automations SET execution_state=?, active_run_id=?, updated_at=? WHERE id=?').run('idle', null, iso(), automationId);
      }
    }
    return executedCount;
  }

  saveWorkspaceApp(input:P2WorkspaceAppInput) {
    if (input.arguments !== undefined && !Array.isArray(input.arguments)) throw new Error('Application arguments must be an array of strings.');
    if (input.enabled !== undefined) assertBoolean(input.enabled, 'Application enabled');
    const presetId=safeText(input.presetId,100,'workspace preset ID'); const label=safeText(input.label,100,'application label'); const executable=safeText(input.executablePath,1024,'executable path');
    if(!isAbsolute(executable)||extname(executable).toLowerCase()!=='.exe')throw new Error('Application must be an absolute path to a Windows .exe file.');
    const args=(input.arguments??[]).slice(0,20);if(args.some(arg=>typeof arg!=='string'||arg.length>500))throw new Error('Invalid application arguments.');
    const cwd=input.workingDirectory??'';if(cwd&&(!isAbsolute(cwd)||cwd.length>1024))throw new Error('Working directory must be an absolute path.');
    const delay = Math.max(0, Math.min(60, Math.floor(input.delaySeconds ?? 0)));
    const req = input.required ? 1 : 0;
    const hc = ['process_spawn', 'file_exists', 'http_ping', 'none'].includes(input.healthCheck ?? '') ? input.healthCheck! : 'process_spawn';
    const target = input.healthCheckTarget ? safeText(input.healthCheckTarget, 1024, 'health check target') : '';
    const display = Math.max(0, Math.min(10, Math.floor(input.targetDisplayIndex ?? 0)));
    const id=input.id??randomUUID(),now=iso();
    const dependsJson = JSON.stringify(input.dependsOn ?? []);
    const waitTimeout = input.waitForProcessTimeoutSeconds ?? 15;

    this.db.prepare(`INSERT INTO p2_workspace_apps(
        id, preset_id, label, executable_path, arguments_json, working_directory,
        launch_order, delay_seconds, required, health_check, health_check_target,
        target_display_index, enabled, depends_on_json, wait_for_timeout_seconds, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET
        preset_id=excluded.preset_id, label=excluded.label, executable_path=excluded.executable_path,
        arguments_json=excluded.arguments_json, working_directory=excluded.working_directory,
        launch_order=excluded.launch_order, delay_seconds=excluded.delay_seconds, required=excluded.required,
        health_check=excluded.health_check, health_check_target=excluded.health_check_target,
        target_display_index=excluded.target_display_index, enabled=excluded.enabled,
        depends_on_json=excluded.depends_on_json, wait_for_timeout_seconds=excluded.wait_for_timeout_seconds,
        updated_at=excluded.updated_at`)
      .run(id, presetId, label, executable, JSON.stringify(args), cwd,
        Math.max(0, Math.min(99, Math.floor(input.launchOrder ?? 0))),
        delay, req, hc, target, display, input.enabled === false ? 0 : 1,
        dependsJson, waitTimeout, now, now);
    return this.db.prepare('SELECT * FROM p2_workspace_apps WHERE id=?').get(id);
  }
  deleteWorkspaceApp(id:string){this.db.prepare('DELETE FROM p2_workspace_apps WHERE id=?').run(id);}
  async launchWorkspaceApps(presetId:string){
    if(process.platform!=='win32')throw new Error('Workspace application groups can be launched on Windows 10/11.');
    const rows=this.db.prepare('SELECT * FROM p2_workspace_apps WHERE preset_id=? AND enabled=1 ORDER BY launch_order,label').all(presetId) as Array<{id:string;label:string;executable_path:string;arguments_json:string;working_directory:string}>;
    if(!rows.length)return [];
    const results=[] as Array<{id:string;label:string;status:string;message:string}>;
    for(const row of rows){
      try{
        await access(row.executable_path);const file=await stat(row.executable_path);if(!file.isFile()||extname(row.executable_path).toLowerCase()!=='.exe')throw new Error('Executable is unavailable.');
        const cwd=row.working_directory||dirname(row.executable_path);if(!isAbsolute(cwd))throw new Error('Working directory must be absolute.');
        const args=json<string[]>(row.arguments_json,[]);await new Promise<void>((resolve,reject)=>{const child=spawn(row.executable_path,args,{cwd,shell:false,windowsHide:false,detached:true,stdio:'ignore'});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
        results.push({id:row.id,label:row.label,status:'launched',message:'Launch request accepted.'});
      }catch(error){results.push({id:row.id,label:row.label,status:'failed',message:error instanceof Error?error.message:'Launch failed.'});}
    }
    return results;
  }

  private normalizeDomain(value:string){
    const raw=safeText(value,253,'domain').toLowerCase().replace(/^https?:\/\//,'').split('/')[0]??'';
    const host=new URL(`http://${raw}`).hostname;
    if(!host.includes('.')||host==='localhost'||host.endsWith('.local'))throw new Error('Enter a public domain such as example.com.');return host;
  }
  saveWebsiteRule(input:P2WebsiteRuleInput){
    const domain=this.normalizeDomain(input.domain);if(!['productive','distracting','neutral'].includes(input.category)||!['track','block'].includes(input.action))throw new Error('Invalid website rule.');
    if(input.workspaceId&&!this.db.prepare('SELECT id FROM workspace_presets WHERE id=?').get(input.workspaceId))throw new Error('Workspace preset not found.');
    const id=input.id??randomUUID(),now=iso(),workspaceId=input.workspaceId??null;
    const exists=this.db.prepare('SELECT id FROM p2_website_rules WHERE domain=? AND workspace_id IS ?').get(domain,workspaceId) as {id:string}|undefined;
    const actualId=exists?.id??id;
    this.db.prepare(`INSERT INTO p2_website_rules(id,domain,category,action,workspace_id,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(domain,workspace_id) DO UPDATE SET category=excluded.category,action=excluded.action,enabled=excluded.enabled,updated_at=excluded.updated_at`)
      .run(actualId,domain,input.category,input.action,workspaceId,input.enabled===false?0:1,now,now);
    return this.db.prepare('SELECT * FROM p2_website_rules WHERE id=?').get(actualId);
  }
  deleteWebsiteRule(id:string){this.db.prepare('DELETE FROM p2_website_rules WHERE id=?').run(id);}
  getPairingToken(){return (this.db.prepare("SELECT value FROM p2_config WHERE key='browser_pairing_token'").get() as {value:string}).value;}
  rotatePairingToken(){const token=randomBytes(24).toString('hex');this.db.prepare("UPDATE p2_config SET value=? WHERE key='browser_pairing_token'").run(token);return token;}
  unpairBrowser(){
    const newToken = this.rotatePairingToken();
    return {
      success: true,
      message: 'Browser pairing token rotated and previous pairings revoked.',
      newToken
    };
  }
  recordBrowserEvent(input:{domain:string;durationSeconds:number;startedAt?:string;browserName?:string;browserProfileId?:string;idempotencyKey?:string}){
    const domain=this.normalizeDomain(input.domain);const duration=Math.max(1,Math.min(3600,Math.floor(input.durationSeconds)));
    const key = input.idempotencyKey ? String(input.idempotencyKey).slice(0, 128) : null;
    if (key) {
      const existing = this.db.prepare('SELECT id, category FROM p2_browser_events WHERE idempotency_key = ?').get(key) as { id: string; category: string } | undefined;
      if (existing) {
        return { accepted: true, duplicate: true, id: existing.id, domain, category: existing.category };
      }
    }
    const active=this.db.prepare("SELECT id,workspace_run_id FROM focus_sessions WHERE status IN ('running','paused') ORDER BY started_at DESC LIMIT 1").get() as {id:string;workspace_run_id:string|null}|undefined;
    const workspaceId = active?.workspace_run_id ? (this.db.prepare('SELECT preset_id FROM workspace_runs WHERE id=?').get(active.workspace_run_id) as {preset_id:string|null}|undefined)?.preset_id ?? null : null;
    const candidates=this.db.prepare('SELECT domain,category,workspace_id FROM p2_website_rules WHERE enabled=1 AND (workspace_id IS NULL OR workspace_id=?) ORDER BY CASE WHEN workspace_id IS NULL THEN 1 ELSE 0 END').all(workspaceId) as Array<{domain:string;category:string;workspace_id:string|null}>;
    const rule=candidates.find(item=>domain===item.domain||domain.endsWith(`.${item.domain}`));
    const id=randomUUID();
    const browser=(input.browserName??'chrome').slice(0, 50);
    const profile=(input.browserProfileId??'default').slice(0, 80);
    this.db.prepare('INSERT INTO p2_browser_events(id,domain,category,started_at,duration_seconds,focus_session_id,workspace_id,source,browser,browser_profile,idempotency_key) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(id,domain,rule?.category??'neutral',input.startedAt??iso(),duration,active?.id??null,workspaceId,'extension',browser,profile,key);
    return {accepted:true,duplicate:false,id,domain,category:rule?.category??'neutral'};
  }
  recordBrowserEventsBatch(events:Array<{domain:string;durationSeconds:number;startedAt?:string;browserName?:string;browserProfileId?:string;idempotencyKey?:string}>){
    const results = [];
    for (const evt of events) {
      try {
        results.push(this.recordBrowserEvent(evt));
      } catch (e) {
        results.push({ accepted: false, duplicate: false, error: e instanceof Error ? e.message : 'Invalid event' });
      }
    }
    return {
      processed: results.length,
      accepted: results.filter(r => r.accepted).length,
      duplicates: results.filter(r => (r as any).duplicate).length,
      results
    };
  }
  logProtectionEvent(params: {
    profileId?: string | null;
    profileName?: string;
    eventType: string;
    targetType: string;
    targetName: string;
    actionTaken: string;
    ruleReason: string;
    details?: Record<string, unknown>;
  }) {
    const id = randomUUID();
    const now = iso();
    this.db.prepare(`
      INSERT INTO p2_protection_history(id, profile_id, profile_name, event_type, target_type, target_name, action_taken, rule_reason, details_json, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)
    `).run(
      id,
      params.profileId ?? null,
      params.profileName ?? 'System',
      params.eventType,
      params.targetType,
      params.targetName,
      params.actionTaken,
      params.ruleReason,
      JSON.stringify(params.details ?? {}),
      now
    );
  }

  saveWebsiteException(domainInput: string, minutes: number, reason = 'Temporary exception requested') {
    const domain = this.normalizeDomain(domainInput);
    if (!Number.isFinite(minutes)) throw new Error('Exception duration must be a number of minutes.');
    const duration = Math.max(1, Math.min(120, Math.floor(minutes)));
    const expires = new Date(Date.now() + duration * 60000).toISOString();
    this.db.prepare('INSERT INTO p2_website_exceptions(id, domain, expires_at, created_at, reason) VALUES(?,?,?,?,?)')
      .run(randomUUID(), domain, expires, iso(), reason);
    this.logProtectionEvent({
      eventType: 'exception_created',
      targetType: 'website',
      targetName: domain,
      actionTaken: 'allowed',
      ruleReason: reason,
      details: { minutes, expiresAt: expires }
    });
    return { domain, expiresAt: expires, reason };
  }

  saveProtectionProfile(input: P2ProtectionProfileInput) {
    const name = safeText(input.name, 80, 'profile name');
    if (!['warn', 'block-websites', 'strict'].includes(input.mode)) throw new Error('Invalid protection mode.');

    let strictModeAcknowledgedAt: string | null = null;
    const existing = input.id ? (this.db.prepare('SELECT * FROM p2_protection_profiles WHERE id=?').get(input.id) as ProtectionProfileRecord | undefined) : undefined;

    if (input.strictModeEnabled) {
      if (!input.strictModeAcknowledged && !existing?.strict_mode_acknowledged_at) {
        throw new Error('Strict mode requires explicit user acknowledgement of data loss risk and OS process limitations.');
      }
      strictModeAcknowledgedAt = existing?.strict_mode_acknowledged_at ?? iso();
    }

    if (input.workspaceId) {
      const ws = this.db.prepare('SELECT id FROM workspace_presets WHERE id=?').get(input.workspaceId);
      if (!ws) throw new Error('Workspace preset not found.');
    }

    const id = input.id ?? randomUUID();
    const now = iso();
    const scheduledJson = JSON.stringify(input.scheduledWindows ?? (existing?.scheduled_windows_json ? JSON.parse(existing.scheduled_windows_json) : []));
    const activeUntil = (input.durationMinutes && input.durationMinutes > 0)
      ? new Date(Date.now() + input.durationMinutes * 60000).toISOString()
      : (existing?.active_until ?? null);

    this.db.prepare(`
      INSERT INTO p2_protection_profiles(
        id, name, mode, enabled, workspace_id, focus_session_only,
        strict_mode_enabled, strict_mode_acknowledged_at, scheduled_windows_json,
        active_until, break_override_enabled, activation_source, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name, mode=excluded.mode, enabled=excluded.enabled,
        workspace_id=excluded.workspace_id, focus_session_only=excluded.focus_session_only,
        strict_mode_enabled=excluded.strict_mode_enabled, strict_mode_acknowledged_at=excluded.strict_mode_acknowledged_at,
        scheduled_windows_json=excluded.scheduled_windows_json, active_until=excluded.active_until,
        break_override_enabled=excluded.break_override_enabled, updated_at=excluded.updated_at
    `).run(
      id,
      name,
      input.mode,
      input.enabled ? 1 : 0,
      input.workspaceId ?? null,
      input.focusSessionOnly ? 1 : 0,
      input.strictModeEnabled ? 1 : 0,
      strictModeAcknowledgedAt,
      scheduledJson,
      activeUntil,
      input.breakOverrideEnabled === false ? 0 : 1,
      'manual',
      now,
      now
    );

    this.logProtectionEvent({
      profileId: id,
      profileName: name,
      eventType: 'profile_saved',
      targetType: 'system',
      targetName: name,
      actionTaken: 'allowed',
      ruleReason: `Protection profile "${name}" saved.`
    });

    return this.db.prepare('SELECT * FROM p2_protection_profiles WHERE id=?').get(id) as ProtectionProfileRecord;
  }

  setProtectionEnabled(id: string, enabled: boolean) {
    const profile = this.db.prepare('SELECT * FROM p2_protection_profiles WHERE id=?').get(id) as ProtectionProfileRecord | undefined;
    if (!profile) throw new Error('Protection profile not found.');
    const now = iso();
    this.db.prepare('UPDATE p2_protection_profiles SET enabled=?, active_until=CASE WHEN ?=0 THEN NULL ELSE active_until END, activation_source=?, updated_at=? WHERE id=?')
      .run(enabled ? 1 : 0, enabled ? 1 : 0, 'manual', now, id);
    this.logProtectionEvent({
      profileId: id,
      profileName: profile.name,
      eventType: enabled ? 'manual_activated' : 'manual_deactivated',
      targetType: 'system',
      targetName: profile.name,
      actionTaken: enabled ? 'allowed' : 'resumed',
      ruleReason: `Profile "${profile.name}" ${enabled ? 'enabled' : 'disabled'} manually.`
    });
  }

  activateProtectionProfile(id: string, durationMinutes?: number, source: 'manual' | 'workspace' | 'focus' | 'schedule' = 'manual') {
    const profile = this.db.prepare('SELECT * FROM p2_protection_profiles WHERE id=?').get(id) as ProtectionProfileRecord | undefined;
    if (!profile) throw new Error('Protection profile not found.');
    const activeUntil = (durationMinutes && durationMinutes > 0)
      ? new Date(Date.now() + durationMinutes * 60000).toISOString()
      : null;
    const now = iso();
    this.db.prepare('UPDATE p2_protection_profiles SET enabled=1, active_until=?, activation_source=?, updated_at=? WHERE id=?')
      .run(activeUntil, source, now, id);
    this.logProtectionEvent({
      profileId: id,
      profileName: profile.name,
      eventType: source === 'schedule' ? 'schedule_activated' : 'manual_activated',
      targetType: 'system',
      targetName: profile.name,
      actionTaken: 'allowed',
      ruleReason: `Profile "${profile.name}" activated via ${source}${durationMinutes ? ` for ${durationMinutes}m` : ''}.`,
      details: { durationMinutes, activeUntil }
    });
    return this.db.prepare('SELECT * FROM p2_protection_profiles WHERE id=?').get(id) as ProtectionProfileRecord;
  }

  deactivateProtectionProfile(id: string) {
    return this.setProtectionEnabled(id, false);
  }

  pauseProtection(minutes: number, reason = 'User requested temporary pause') {
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 120) {
      throw new Error('Pause duration must be between 1 and 120 minutes.');
    }
    const pausedUntil = new Date(Date.now() + minutes * 60000).toISOString();
    this.db.prepare("INSERT INTO p2_config(key, value) VALUES('protection_paused_until', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(pausedUntil);
    this.db.prepare('UPDATE p2_protection_profiles SET paused_until=? WHERE enabled=1').run(pausedUntil);
    this.logProtectionEvent({
      eventType: 'pause',
      targetType: 'system',
      targetName: 'Focus Protection',
      actionTaken: 'paused',
      ruleReason: reason,
      details: { minutes, pausedUntil }
    });
    return { isPaused: true, pausedUntil, minutes };
  }

  resumeProtection() {
    this.db.prepare("DELETE FROM p2_config WHERE key='protection_paused_until'").run();
    this.db.prepare('UPDATE p2_protection_profiles SET paused_until=NULL').run();
    this.logProtectionEvent({
      eventType: 'resume',
      targetType: 'system',
      targetName: 'Focus Protection',
      actionTaken: 'resumed',
      ruleReason: 'Protection resumed by user.'
    });
    return { isPaused: false };
  }

  emergencyOverride(reason: string, acknowledged: boolean, durationMinutes = 30) {
    if (!acknowledged) {
      throw new Error('Emergency override requires explicit acknowledgement.');
    }
    const safeReason = safeText(reason, 300, 'emergency override reason');
    const safeDuration = Number.isFinite(durationMinutes) ? Math.max(5, Math.min(180, Math.floor(durationMinutes))) : 30;
    const overrideUntil = new Date(Date.now() + safeDuration * 60000).toISOString();
    this.db.prepare("INSERT INTO p2_config(key, value) VALUES('protection_emergency_override', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify({ overrideUntil, reason: safeReason, createdAt: iso() }));
    this.logProtectionEvent({
      eventType: 'override_emergency',
      targetType: 'system',
      targetName: 'Focus Protection',
      actionTaken: 'overridden',
      ruleReason: safeReason,
      details: { durationMinutes, overrideUntil }
    });
    return { isOverridden: true, overrideUntil, reason: safeReason };
  }

  async requestEmergencyOverride(reason: string, acknowledged: boolean, durationMinutes = 30) {
    if (!acknowledged) throw new Error('Emergency override requires explicit acknowledgement.');
    const safeReason = safeText(reason, 300, 'emergency override reason');
    const state = this.getProtectionState();
    if (state.activeProfile?.strict_mode_enabled) {
      await new Promise<void>(resolveDelay => setTimeout(resolveDelay, 5000));
    }
    return this.emergencyOverride(safeReason, true, durationMinutes);
  }

  clearEmergencyOverride() {
    this.db.prepare("DELETE FROM p2_config WHERE key='protection_emergency_override'").run();
    this.logProtectionEvent({
      eventType: 'override_cleared',
      targetType: 'system',
      targetName: 'Focus Protection',
      actionTaken: 'resumed',
      ruleReason: 'Emergency override cleared.'
    });
    return { isOverridden: false };
  }

  deleteProtectionProfile(id: string) {
    this.db.prepare('DELETE FROM p2_protection_rules WHERE profile_id=?').run(id);
    this.db.prepare('DELETE FROM p2_protection_profiles WHERE id=?').run(id);
  }

  saveProtectionRule(input: P2ProtectionRuleInput) {
    const pattern = input.entityType === 'website'
      ? this.normalizeDomain(input.pattern)
      : safeText(input.pattern, 180, 'application name');
    if (!['application', 'website'].includes(input.entityType) || !['warn', 'block', 'allow'].includes(input.action)) {
      throw new Error('Invalid protection rule.');
    }
    const profile = this.db.prepare('SELECT id, name, mode, strict_mode_enabled FROM p2_protection_profiles WHERE id=?').get(input.profileId) as { id: string; name: string; mode: string; strict_mode_enabled: number } | undefined;
    if (!profile) throw new Error('Protection profile not found.');

    if (input.entityType === 'application' && input.action === 'block' && profile.mode !== 'strict' && !profile.strict_mode_enabled) {
      throw new Error('Application blocking is not implemented for non-strict profiles to prevent destructive termination.');
    }

    const id = input.id ?? randomUUID();
    const now = iso();
    const ruleType = input.action === 'allow' ? 'allowlist' : 'blocklist';
    const reason = input.reason ? safeText(input.reason, 300, 'rule reason') : `${input.action === 'block' ? 'Blocked' : (input.action === 'allow' ? 'Allowed' : 'Warning for')} ${pattern}`;

    this.db.prepare(`
      INSERT INTO p2_protection_rules(id, profile_id, entity_type, pattern, action, rule_type, reason, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET pattern=excluded.pattern, action=excluded.action, rule_type=excluded.rule_type, reason=excluded.reason, updated_at=excluded.updated_at
    `).run(id, input.profileId, input.entityType, pattern, input.action, ruleType, reason, now, now);

    return this.db.prepare('SELECT * FROM p2_protection_rules WHERE id=?').get(id) as ProtectionRuleRecord;
  }

  deleteProtectionRule(id: string) {
    this.db.prepare('DELETE FROM p2_protection_rules WHERE id=?').run(id);
  }

  checkScheduledProtection(now: Date = new Date()) {
    const nowIso = now.toISOString();

    // 1. Expire website exceptions
    const expiredExceptions = this.db.prepare('SELECT domain FROM p2_website_exceptions WHERE expires_at<=?').all(nowIso) as Array<{ domain: string }>;
    if (expiredExceptions.length > 0) {
      for (const e of expiredExceptions) {
        this.logProtectionEvent({
          eventType: 'exception_expired',
          targetType: 'website',
          targetName: e.domain,
          actionTaken: 'expired',
          ruleReason: `Temporary exception for ${e.domain} expired.`
        });
      }
      this.db.prepare('DELETE FROM p2_website_exceptions WHERE expires_at<=?').run(nowIso);
    }

    // 2. Check emergency override expiration
    const overrideRow = this.db.prepare("SELECT value FROM p2_config WHERE key='protection_emergency_override'").get() as { value: string } | undefined;
    if (overrideRow) {
      const ov = json<{ overrideUntil: string }>(overrideRow.value, { overrideUntil: '' });
      if (ov.overrideUntil && ov.overrideUntil <= nowIso) {
        this.db.prepare("DELETE FROM p2_config WHERE key='protection_emergency_override'").run();
        this.logProtectionEvent({
          eventType: 'auto_expired',
          targetType: 'system',
          targetName: 'Emergency Override',
          actionTaken: 'expired',
          ruleReason: 'Emergency override period expired automatically.'
        });
      }
    }

    // 3. Check pause expiration
    const pauseRow = this.db.prepare("SELECT value FROM p2_config WHERE key='protection_paused_until'").get() as { value: string } | undefined;
    if (pauseRow && pauseRow.value <= nowIso) {
      this.db.prepare("DELETE FROM p2_config WHERE key='protection_paused_until'").run();
      this.db.prepare('UPDATE p2_protection_profiles SET paused_until=NULL WHERE paused_until<=?').run(nowIso);
      this.logProtectionEvent({
        eventType: 'auto_expired',
        targetType: 'system',
        targetName: 'Protection Pause',
        actionTaken: 'expired',
        ruleReason: 'Protection pause expired. Enforcement resumed.'
      });
    }

    // 4. Auto-expire profiles with active_until <= now
    const expiringProfiles = this.db.prepare('SELECT id, name FROM p2_protection_profiles WHERE enabled=1 AND active_until IS NOT NULL AND active_until<=?').all(nowIso) as Array<{ id: string; name: string }>;
    for (const p of expiringProfiles) {
      this.db.prepare('UPDATE p2_protection_profiles SET enabled=0, active_until=NULL, updated_at=? WHERE id=?').run(nowIso, p.id);
      this.logProtectionEvent({
        profileId: p.id,
        profileName: p.name,
        eventType: 'auto_expired',
        targetType: 'system',
        targetName: p.name,
        actionTaken: 'expired',
        ruleReason: `Protection profile "${p.name}" duration expired automatically.`
      });
    }

    // 5. Check scheduled windows on profiles
    const scheduledProfiles = this.db.prepare("SELECT * FROM p2_protection_profiles WHERE scheduled_windows_json != '[]'").all() as ProtectionProfileRecord[];
    for (const sp of scheduledProfiles) {
      const windows = json<ProtectionScheduleWindow[]>(sp.scheduled_windows_json ?? '[]', []);
      const windowCheck = isScheduledWindowActive(windows, now);
      if (windowCheck.isActive && !sp.enabled) {
        this.db.prepare("UPDATE p2_protection_profiles SET enabled=1, activation_source='schedule', updated_at=? WHERE id=?").run(nowIso, sp.id);
        this.logProtectionEvent({
          profileId: sp.id,
          profileName: sp.name,
          eventType: 'schedule_activated',
          targetType: 'system',
          targetName: sp.name,
          actionTaken: 'allowed',
          ruleReason: `Scheduled quiet/protection window activated for profile "${sp.name}".`
        });
      } else if (!windowCheck.isActive && sp.enabled && sp.activation_source === 'schedule') {
        this.db.prepare("UPDATE p2_protection_profiles SET enabled=0, activation_source='manual', updated_at=? WHERE id=?").run(nowIso, sp.id);
        this.logProtectionEvent({
          profileId: sp.id,
          profileName: sp.name,
          eventType: 'auto_expired',
          targetType: 'system',
          targetName: sp.name,
          actionTaken: 'expired',
          ruleReason: `Scheduled protection window ended for profile "${sp.name}".`
        });
      }
    }
  }

  evaluateAppEnforcement(appName: string, windowTitle = '', isProcessVerified = true, hasUnsavedWork = false): AppEnforcementResult {
    this.checkScheduledProtection();
    const state = this.getProtectionState();
    const rules = state.activeProfile
      ? (this.db.prepare('SELECT * FROM p2_protection_rules WHERE profile_id=?').all(state.activeProfile.id) as ProtectionRuleRecord[])
      : [];

    const result = evaluateAppProtection({
      appName,
      profile: state.activeProfile,
      rules,
      isProcessVerified,
      hasUnsavedWork,
      isPaused: state.isPaused,
      isOverridden: state.isOverridden,
      isBreakActive: state.breakOverrideActive
    });

    if (result.action !== 'allow') {
      this.logProtectionEvent({
        profileId: state.activeProfile?.id ?? null,
        profileName: state.activeProfile?.name ?? 'None',
        eventType: result.action === 'verification_failed' ? 'verification_failed' : 'warn',
        targetType: 'application',
        targetName: appName,
        actionTaken: result.action === 'prompt' || result.action === 'block' ? 'prompted' : 'warned',
        ruleReason: result.reason,
        details: { windowTitle, safeHandlingNotice: result.safeHandlingNotice }
      });
    }

    return result;
  }

  getProtectionState(now: Date = new Date()): ProtectionStateView {
    this.checkScheduledProtection(now);
    const nowIso = now.toISOString();

    // Check emergency override
    const overrideRow = this.db.prepare("SELECT value FROM p2_config WHERE key='protection_emergency_override'").get() as { value: string } | undefined;
    let isOverridden = false;
    let overrideUntil: string | null = null;
    let overrideReason: string | null = null;
    if (overrideRow) {
      const ov = json<{ overrideUntil: string; reason: string }>(overrideRow.value, { overrideUntil: '', reason: '' });
      if (ov.overrideUntil && ov.overrideUntil > nowIso) {
        isOverridden = true;
        overrideUntil = ov.overrideUntil;
        overrideReason = ov.reason;
      }
    }

    // Check pause
    const pauseRow = this.db.prepare("SELECT value FROM p2_config WHERE key='protection_paused_until'").get() as { value: string } | undefined;
    let isPaused = false;
    let pausedUntil: string | null = null;
    if (pauseRow && pauseRow.value > nowIso) {
      isPaused = true;
      pausedUntil = pauseRow.value;
    }

    // Check break session
    const breakSession = this.db.prepare("SELECT id FROM break_sessions WHERE status IN ('running','paused')").get();
    const breakOverrideActive = Boolean(breakSession);

    // Active focus session and workspace
    const focus = this.db.prepare("SELECT id, workspace_run_id, status FROM focus_sessions WHERE status IN ('running','paused') ORDER BY started_at DESC LIMIT 1").get() as { id: string; workspace_run_id: string | null; status: string } | undefined;
    const focusEnforcementActive = focus?.status === 'running' && !breakOverrideActive;
    const workspaceId = focus?.workspace_run_id
      ? (this.db.prepare('SELECT preset_id FROM workspace_runs WHERE id=?').get(focus.workspace_run_id) as { preset_id: string | null } | undefined)?.preset_id ?? null
      : null;

    // Profiles query
    const profiles = this.db.prepare('SELECT * FROM p2_protection_profiles ORDER BY created_at').all() as ProtectionProfileRecord[];
    const enabledProfiles = profiles.filter(p => Boolean(p.enabled));
    const eligibleProfiles = focus
      ? enabledProfiles
      : enabledProfiles.filter(p => !p.focus_session_only);

    // Resolve active profile by priority:
    let activeProfile: ProtectionProfileRecord | null = null;
    if (focus) {
      activeProfile = enabledProfiles.find(p => p.focus_session_only) ?? null;
    }
    if (!activeProfile && workspaceId) {
      activeProfile = eligibleProfiles.find(p => p.workspace_id === workspaceId) ?? null;
    }
    if (!activeProfile && eligibleProfiles.length > 0) {
      activeProfile = eligibleProfiles.find(p => p.mode === 'strict') ||
        eligibleProfiles.find(p => p.mode === 'block-websites') ||
        eligibleProfiles[0]!;
    }

    // Protection rules
    const rules = this.db.prepare('SELECT * FROM p2_protection_rules ORDER BY created_at DESC').all() as ProtectionRuleRecord[];

    // Blocked domains calculation
    const rawWebsiteRules = this.db.prepare('SELECT domain,category,action,enabled,workspace_id FROM p2_website_rules WHERE enabled=1 AND (workspace_id IS NULL OR workspace_id=?) ORDER BY CASE WHEN workspace_id IS NULL THEN 1 ELSE 0 END').all(workspaceId) as Array<{ domain: string; category: string; action: string; enabled: number; workspace_id: string | null }>;
    const effectiveWebRules = new Map<string, { domain: string; category: string; action: string; enabled: number }>();
    for (const r of rawWebsiteRules) if (!effectiveWebRules.has(r.domain)) effectiveWebRules.set(r.domain, r);

    let blocks: string[] = [];
    if (focusEnforcementActive && activeProfile && (activeProfile.mode === 'block-websites' || activeProfile.mode === 'strict')) {
      blocks = [...effectiveWebRules.values()].filter(r => r.action === 'block').map(r => r.domain);
      const extraProfileRules = rules.filter(r => r.profile_id === activeProfile?.id && r.entity_type === 'website' && r.action === 'block');
      blocks = [...new Set([...blocks, ...extraProfileRules.map(r => this.normalizeDomain(r.pattern))])];
    }

    // Allowed domains (explicit allow rules on active profile)
    const allowedFromRules = activeProfile
      ? rules.filter(r => r.profile_id === activeProfile?.id && r.entity_type === 'website' && r.action === 'allow').map(r => this.normalizeDomain(r.pattern))
      : [];

    const exceptionRows = this.db.prepare('SELECT domain, expires_at, reason FROM p2_website_exceptions WHERE expires_at>?').all(nowIso) as Array<{ domain: string; expires_at: string; reason: string }>;
    const exceptions = exceptionRows.map(e => ({ domain: e.domain, expiresAt: e.expires_at, reason: e.reason }));
    const allowedDomains = [...new Set([...allowedFromRules, ...exceptionRows.map(e => e.domain)])];

    // Filter blocked domains removing allowed ones
    const filteredBlocked = blocks.filter(domain => !allowedDomains.some(allowed => domain === allowed || domain.endsWith(`.${allowed}`)));

    // Generate Chrome/Edge Declarative Net Request rules
    const dnrRules = generateDnrRules({
      blockedDomains: filteredBlocked,
      allowedDomains,
      exceptions,
      profileName: activeProfile?.name ?? 'Focus Protection',
      reason: activeProfile ? `Blocked by profile "${activeProfile.name}"` : 'Website restriction active',
      isPaused: isPaused || !focusEnforcementActive,
      isOverridden
    });

    // Calculate next scheduled activation across all profiles
    let nextScheduledActivation: string | null = null;
    for (const p of profiles) {
      if (p.scheduled_windows_json && p.scheduled_windows_json !== '[]') {
        const windows = json<ProtectionScheduleWindow[]>(p.scheduled_windows_json, []);
        const nextTime = calculateNextProtectionSchedule(windows, now);
        if (nextTime) {
          if (!nextScheduledActivation || nextTime.getTime() < new Date(nextScheduledActivation).getTime()) {
            nextScheduledActivation = nextTime.toISOString();
          }
        }
      }
    }

    const recentHistory = this.getProtectionHistory({ limit: 25 });

    return {
      activeProfile,
      profiles,
      rules,
      isPaused,
      pausedUntil,
      isOverridden,
      overrideUntil,
      overrideReason,
      breakOverrideActive,
      dnrRules,
      blockedDomains: filteredBlocked,
      allowedDomains,
      exceptions,
      nextScheduledActivation,
      recentHistory
    };
  }

  getProtectionHistory(options?: { profileId?: string; eventType?: string; limit?: number }): ProtectionHistoryItem[] {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    let query = 'SELECT * FROM p2_protection_history WHERE 1=1';
    const params: unknown[] = [];
    if (options?.profileId) {
      query += ' AND profile_id=?';
      params.push(options.profileId);
    }
    if (options?.eventType) {
      query += ' AND event_type=?';
      params.push(options.eventType);
    }
    query += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const rows = this.db.prepare(query).all(...params) as Array<{
      id: string;
      profile_id: string | null;
      profile_name: string;
      event_type: string;
      target_type: string;
      target_name: string;
      action_taken: string;
      rule_reason: string;
      details_json: string;
      created_at: string;
    }>;

    return rows.map(r => ({
      id: r.id,
      profileId: r.profile_id,
      profileName: r.profile_name,
      eventType: r.event_type as any,
      targetType: r.target_type as any,
      targetName: r.target_name,
      actionTaken: r.action_taken as any,
      ruleReason: r.rule_reason,
      details: json<Record<string, unknown>>(r.details_json, {}),
      createdAt: r.created_at
    }));
  }

  getBrowserRules() {
    const protState = this.getProtectionState();
    const focus = this.db.prepare("SELECT workspace_run_id FROM focus_sessions WHERE status IN ('running','paused') ORDER BY started_at DESC LIMIT 1").get() as { workspace_run_id: string | null } | undefined;
    const workspaceId = focus?.workspace_run_id
      ? (this.db.prepare('SELECT preset_id FROM workspace_runs WHERE id=?').get(focus.workspace_run_id) as { preset_id: string | null } | undefined)?.preset_id ?? null
      : null;
    const rawRules = this.db.prepare('SELECT domain,category,action,enabled,workspace_id FROM p2_website_rules WHERE enabled=1 AND (workspace_id IS NULL OR workspace_id=?) ORDER BY CASE WHEN workspace_id IS NULL THEN 1 ELSE 0 END').all(workspaceId) as Array<{ domain: string; category: string; action: string; enabled: number; workspace_id: string | null }>;
    const effective = new Map<string, { domain: string; category: string; action: string; enabled: number }>();
    for (const rule of rawRules) if (!effective.has(rule.domain)) effective.set(rule.domain, rule);
    const rules = [...effective.values()];

    return {
      rules,
      blockedDomains: protState.blockedDomains,
      allowedDomains: protState.allowedDomains,
      exceptions: protState.exceptions,
      dnrRules: protState.dnrRules,
      activeProfile: protState.activeProfile ? {
        id: protState.activeProfile.id,
        name: protState.activeProfile.name,
        mode: protState.activeProfile.mode,
        strictModeEnabled: Boolean(protState.activeProfile.strict_mode_enabled)
      } : null,
      isPaused: protState.isPaused,
      pausedUntil: protState.pausedUntil,
      isOverridden: protState.isOverridden,
      overrideReason: protState.overrideReason,
      protectionReason: protState.activeProfile ? `Protected by profile "${protState.activeProfile.name}"` : 'Standard domain tracking',
      workspaceId,
      trackingEnabled: true
    };
  }

  configureCalendar(provider:Provider,clientId:string,tenantId='common'){
    assertProvider(provider);
    const id=safeText(clientId,250,'OAuth client ID');const tenant=safeText(tenantId||'common',120,'Microsoft tenant');
    this.db.prepare(`INSERT INTO p2_calendar_connections(provider,client_id,tenant_id) VALUES(?,?,?) ON CONFLICT(provider) DO UPDATE SET client_id=excluded.client_id,tenant_id=excluded.tenant_id`).run(provider,id,provider==='microsoft'?tenant:'common');
    return this.getState().calendarConnections;
  }
  beginCalendarOAuth(provider:Provider){
    assertProvider(provider);
    const connection=this.db.prepare('SELECT client_id,tenant_id FROM p2_calendar_connections WHERE provider=?').get(provider) as {client_id:string;tenant_id:string}|undefined;
    if(!connection?.client_id)throw new Error(`Configure your ${provider==='google'?'Google':'Microsoft'} OAuth client ID first.`);
    const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url'),state=randomBytes(24).toString('hex');
    this.db.prepare('INSERT INTO p2_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(`oauth_${provider}`,JSON.stringify({verifier,state,createdAt:iso()}));
    const redirect=provider==='google'?'http://127.0.0.1:47831/oauth/google':'http://localhost:47831/oauth/microsoft';
    const auth=provider==='google'?'https://accounts.google.com/o/oauth2/v2/auth':`https://login.microsoftonline.com/${encodeURIComponent(connection.tenant_id)}/oauth2/v2.0/authorize`;
    const params=new URLSearchParams({client_id:connection.client_id,response_type:'code',redirect_uri:redirect,scope:provider==='google'?'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly':'offline_access User.Read Calendars.ReadWrite Calendars.Read',state,code_challenge:challenge,code_challenge_method:'S256',response_mode:'query'});
    if(provider==='google'){params.set('access_type','offline');params.set('prompt','consent');}
    return `${auth}?${params.toString()}`;
  }
  async handleOAuthCallback(provider:Provider,callbackUrl:string){
    assertProvider(provider);
    const parsed=new URL(callbackUrl),error=parsed.searchParams.get('error');if(error)throw new Error(`Calendar authorization failed: ${error}`);
    const code=parsed.searchParams.get('code'),state=parsed.searchParams.get('state');if(!code||!state)throw new Error('Calendar authorization response is incomplete.');
    const saved=this.db.prepare('SELECT value FROM p2_config WHERE key=?').get(`oauth_${provider}`) as {value:string}|undefined;const pending=saved?json<{verifier:string;state:string;createdAt:string}>(saved.value,{verifier:'',state:'',createdAt:''}):null;
    if(!pending||pending.state!==state||Date.now()-new Date(pending.createdAt).getTime()>10*60*1000)throw new Error('Calendar authorization expired or the state check failed. Try connecting again.');
    const connection=this.db.prepare('SELECT client_id,tenant_id FROM p2_calendar_connections WHERE provider=?').get(provider) as {client_id:string;tenant_id:string};
    const redirect=provider==='google'?'http://127.0.0.1:47831/oauth/google':'http://localhost:47831/oauth/microsoft';
    const endpoint=provider==='google'?'https://oauth2.googleapis.com/token':`https://login.microsoftonline.com/${encodeURIComponent(connection.tenant_id)}/oauth2/v2.0/token`;
    const body=new URLSearchParams({client_id:connection.client_id,grant_type:'authorization_code',code,redirect_uri:redirect,code_verifier:pending.verifier});
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});const token=await response.json() as {access_token?:string;refresh_token?:string;expires_in?:number;scope?:string;error_description?:string};
    if(!response.ok||!token.access_token)throw new Error(token.error_description??'Could not exchange the calendar authorization code.');
    if(!this.vault)throw new Error('Secure token storage is unavailable on this device.');
    const account=await this.lookupAccount(provider,token.access_token).catch(()=> ({email:'',name:''}));
    this.db.prepare(`UPDATE p2_calendar_connections SET encrypted_access_token=?,encrypted_refresh_token=?,expires_at=?,connected=1,account_email=?,display_name=?,last_error='',scopes_json=? WHERE provider=?`)
      .run(this.vault.encrypt(token.access_token),token.refresh_token?this.vault.encrypt(token.refresh_token):'',new Date(Date.now()+(token.expires_in??3600)*1000).toISOString(),account.email,account.name,JSON.stringify((token.scope??'').split(' ')),provider);
    this.db.prepare(`INSERT INTO p2_calendar_sources(id, provider, calendar_id, name, is_primary, selected, updated_at) VALUES(?,?,?,?,1,1,?) ON CONFLICT(provider, calendar_id) DO UPDATE SET updated_at=excluded.updated_at`)
      .run(`${provider}:primary`, provider, 'primary', `${provider === 'google' ? 'Primary Google' : 'Default Outlook'} Calendar`, iso());
    this.db.prepare('DELETE FROM p2_config WHERE key=?').run(`oauth_${provider}`);
    return {provider,accountEmail:account.email,displayName:account.name};
  }
  private async lookupAccount(provider:Provider,token:string):Promise<{email:string;name:string}>{const url=provider==='google'?'https://www.googleapis.com/oauth2/v2/userinfo':'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName';const response=await fetch(url,{headers:{Authorization:`Bearer ${token}`}});if(!response.ok)return {email:'',name:''};const data=await response.json() as {email?:string;mail?:string;userPrincipalName?:string;displayName?:string;name?:string};const email=data.email??data.mail??data.userPrincipalName??'';const name=data.displayName??data.name??email;return {email,name};}
  private async accessToken(provider:Provider):Promise<string>{
    const row=this.db.prepare('SELECT * FROM p2_calendar_connections WHERE provider=? AND connected=1').get(provider) as {client_id:string;tenant_id:string;encrypted_access_token:string;encrypted_refresh_token:string;expires_at:string|null}|undefined;
    if(!row)throw new Error(`Connect ${provider==='google'?'Google Calendar':'Microsoft Outlook Calendar'} first.`);
    if(row.expires_at&&new Date(row.expires_at).getTime()>Date.now()+60000)return this.vault.decrypt(row.encrypted_access_token);
    if(!row.encrypted_refresh_token){this.db.prepare("UPDATE p2_calendar_connections SET last_error='The calendar refresh token is missing. Please reconnect.' WHERE provider=?").run(provider);throw new Error('The calendar refresh token is missing. Disconnect and reconnect the account.');}
    const refresh=this.vault.decrypt(row.encrypted_refresh_token),endpoint=provider==='google'?'https://oauth2.googleapis.com/token':`https://login.microsoftonline.com/${encodeURIComponent(row.tenant_id)}/oauth2/v2.0/token`;
    const body=new URLSearchParams({client_id:row.client_id,grant_type:'refresh_token',refresh_token:refresh,scope:provider==='google'?'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly':'offline_access User.Read Calendars.ReadWrite Calendars.Read'});
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});const data=await response.json() as {access_token?:string;refresh_token?:string;expires_in?:number;error_description?:string};
    if(!response.ok||!data.access_token){const err=data.error_description??'Calendar token refresh failed.';this.db.prepare('UPDATE p2_calendar_connections SET last_error=? WHERE provider=?').run(err,provider);throw new Error(err);}
    this.db.prepare("UPDATE p2_calendar_connections SET encrypted_access_token=?,encrypted_refresh_token=?,expires_at=?,last_error='' WHERE provider=?").run(this.vault.encrypt(data.access_token),data.refresh_token?this.vault.encrypt(data.refresh_token):row.encrypted_refresh_token,new Date(Date.now()+(data.expires_in??3600)*1000).toISOString(),provider);return data.access_token;
  }
  async listCalendarSources(provider:Provider):Promise<CalendarSource[]>{
    assertProvider(provider);
    try{
      const token=await this.accessToken(provider);
      if(provider==='google'){
        const res=await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList',{headers:{Authorization:`Bearer ${token}`}});
        if(res.ok){const data=await res.json() as {items?:Array<{id:string;summary?:string;primary?:boolean}>};const upsert=this.db.prepare('INSERT INTO p2_calendar_sources(id,provider,calendar_id,name,is_primary,selected,updated_at) VALUES(?,?,?,?,?,1,?) ON CONFLICT(provider,calendar_id) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at');for(const item of data.items??[]){upsert.run(`${provider}:${item.id}`,provider,item.id,item.summary||'Calendar',item.primary?1:0,iso());}}
      }else{
        const res=await fetch('https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,isDefaultCalendar',{headers:{Authorization:`Bearer ${token}`}});
        if(res.ok){const data=await res.json() as {value?:Array<{id:string;name?:string;isDefaultCalendar?:boolean}>};const upsert=this.db.prepare('INSERT INTO p2_calendar_sources(id,provider,calendar_id,name,is_primary,selected,updated_at) VALUES(?,?,?,?,?,1,?) ON CONFLICT(provider,calendar_id) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at');for(const item of data.value??[]){upsert.run(`${provider}:${item.id}`,provider,item.id,item.name||'Calendar',item.isDefaultCalendar?1:0,iso());}}
      }
    }catch{}
    return this.db.prepare('SELECT * FROM p2_calendar_sources WHERE provider=? ORDER BY is_primary DESC, name').all(provider) as CalendarSource[];
  }
  toggleCalendarSource(provider:Provider,calendarId:string,selected:boolean):CalendarSource[]{
    assertProvider(provider);
    this.db.prepare('UPDATE p2_calendar_sources SET selected=?,updated_at=? WHERE provider=? AND calendar_id=?').run(selected?1:0,iso(),provider,calendarId);
    return this.db.prepare('SELECT * FROM p2_calendar_sources WHERE provider=? ORDER BY is_primary DESC, name').all(provider) as CalendarSource[];
  }
  async syncCalendar(provider:Provider):Promise<{provider:string;synced:number}>{
    assertProvider(provider);
    const conn=this.db.prepare('SELECT * FROM p2_calendar_connections WHERE provider=? AND connected=1').get(provider) as {sync_token?:string;delta_link?:string}|undefined;
    if(!conn)throw new Error(`Connect ${provider==='google'?'Google Calendar':'Microsoft Outlook Calendar'} first.`);
    let token='';try{token=await this.accessToken(provider);}catch(err){const msg=err instanceof Error?err.message:'Authentication failed';this.db.prepare('UPDATE p2_calendar_connections SET last_error=? WHERE provider=?').run(msg,provider);throw err;}
    const start=new Date(Date.now()-7*86400000),end=new Date(Date.now()+30*86400000);const parsedEvents:NormalizedCalendarEvent[]=[];let nextSyncToken='',nextDeltaLink='';
    if(provider==='google'){
      let pageToken:string|null=null,hasGone=false;
      while(true){
        const params=new URLSearchParams({maxResults:'250',singleEvents:'true'});
        if(conn.sync_token&&!hasGone)params.set('syncToken',conn.sync_token);else{params.set('timeMin',start.toISOString());params.set('timeMax',end.toISOString());params.set('orderBy','startTime');}
        if(pageToken)params.set('pageToken',pageToken);
        const res=await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,{headers:{Authorization:`Bearer ${token}`}});
        if(res.status===410){this.db.prepare("UPDATE p2_calendar_connections SET sync_token='' WHERE provider=?").run(provider);conn.sync_token='';hasGone=true;pageToken=null;continue;}
        const data=await res.json() as {items?:Array<Record<string,any>>;nextPageToken?:string;nextSyncToken?:string;error?:{message:string}};
        if(!res.ok)throw new Error(data.error?.message??'Google Calendar sync failed.');
        for(const raw of data.items??[]){const parsed=parseGoogleEvent(raw,'primary');if(parsed)parsedEvents.push(parsed);}
        pageToken=data.nextPageToken??null;if(data.nextSyncToken)nextSyncToken=data.nextSyncToken;
        if(!pageToken)break;
      }
    }else{
      let nextUrl:string|null=conn.delta_link||`https://graph.microsoft.com/v1.0/me/calendarView?${new URLSearchParams({startDateTime:start.toISOString(),endDateTime:end.toISOString(),'$orderby':'start/dateTime','$top':'250','$select':'id,subject,start,end,isAllDay,showAs,isCancelled'}).toString()}`;
      let hasGone=false;
      while(nextUrl){
        const res=await fetch(nextUrl,{headers:{Authorization:`Bearer ${token}`}});
        if(!res.ok && conn.delta_link && !hasGone){
          this.db.prepare("UPDATE p2_calendar_connections SET delta_link='' WHERE provider=?").run(provider);
          conn.delta_link='';
          hasGone=true;
          nextUrl=`https://graph.microsoft.com/v1.0/me/calendarView?${new URLSearchParams({startDateTime:start.toISOString(),endDateTime:end.toISOString(),'$orderby':'start/dateTime','$top':'250','$select':'id,subject,start,end,isAllDay,showAs,isCancelled'}).toString()}`;
          continue;
        }
        const data=await res.json() as {value?:Array<Record<string,any>>;'@odata.nextLink'?:string;'@odata.deltaLink'?:string;error?:{message:string}};
        if(!res.ok)throw new Error(data.error?.message??'Microsoft Calendar sync failed.');
        for(const raw of data.value??[]){const parsed=parseMicrosoftEvent(raw,'primary');if(parsed)parsedEvents.push(parsed);}
        nextUrl=data['@odata.nextLink']??null;if(data['@odata.deltaLink'])nextDeltaLink=data['@odata.deltaLink'];
      }
    }
    const upsert=this.db.prepare(`INSERT INTO p2_calendar_events(id,provider,provider_event_id,calendar_id,title,start_at,end_at,all_day,status,is_focus_block,task_id,prep_minutes,cleanup_minutes,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(provider,provider_event_id) DO UPDATE SET title=excluded.title,start_at=excluded.start_at,end_at=excluded.end_at,all_day=excluded.all_day,status=excluded.status,is_focus_block=excluded.is_focus_block,updated_at=excluded.updated_at`);
    const tx=this.db.transaction((items:NormalizedCalendarEvent[])=>{for(const item of items){upsert.run(item.id,item.provider,item.providerEventId,item.calendarId,item.title.slice(0,300),item.startAt,item.endAt,item.allDay?1:0,item.status,item.isFocusBlock?1:0,item.taskId??null,item.prepMinutes,item.cleanupMinutes,iso());}});
    tx(parsedEvents);
    this.db.prepare("UPDATE p2_calendar_connections SET last_sync_at=?,last_error='',sync_token=COALESCE(NULLIF(?,''),sync_token),delta_link=COALESCE(NULLIF(?,''),delta_link) WHERE provider=?").run(iso(),nextSyncToken,nextDeltaLink,provider);
    this.purgeExpiredCalendarEvents(30,90);
    return {provider,synced:parsedEvents.length};
  }
  purgeExpiredCalendarEvents(pastDays=30,futureDays=90):number{
    const minStart=new Date(Date.now()-pastDays*86400000).toISOString(),maxStart=new Date(Date.now()+futureDays*86400000).toISOString();
    return this.db.prepare('DELETE FROM p2_calendar_events WHERE end_at < ? OR start_at > ?').run(minStart,maxStart).changes;
  }
  getFocusSuggestions(daysAhead?:number,bufferMinutes?:number):FocusBlockSuggestion[]{
    return this.getCalendarSchedule({days:daysAhead,bufferMinutes}).focusSuggestions;
  }
  getCalendarSchedule(options?:{date?:string;days?:number;bufferMinutes?:number}):CalendarScheduleView{
    const days=Math.max(1,Math.min(30,options?.days??7)),bufferMinutes=Math.max(0,Math.min(60,options?.bufferMinutes??5));
    const now=options?.date?new Date(options.date):new Date();
    const rangeStart=new Date(now);rangeStart.setHours(0,0,0,0);const rangeEnd=new Date(rangeStart.getTime()+days*86400000);
    const events=this.db.prepare("SELECT * FROM p2_calendar_events WHERE end_at >= ? AND start_at <= ? AND status != 'cancelled' ORDER BY start_at").all(rangeStart.toISOString(),rangeEnd.toISOString()) as CalendarEventItem[];
    const busyWindows=computeBusyWindows(events,rangeStart,rangeEnd,bufferMinutes);
    const availableSlots=computeAvailableSlots(busyWindows,rangeStart,rangeEnd,15);
    const tasks=this.db.prepare("SELECT id, title, description, project_id as projectId, status, priority, estimated_minutes as estimatedMinutes, due_at as dueAt, parent_task_id as parentTaskId, sort_order as sortOrder, is_archived as isArchived, created_at as createdAt, updated_at as updatedAt, completed_at as completedAt FROM tasks WHERE status != 'completed' AND status != 'cancelled' ORDER BY created_at DESC LIMIT 30").all() as TaskRecord[];
    const focusSuggestions=generateFocusSuggestions({events,tasks,workingDays:[1,2,3,4,5],workStartTime:'09:00',workEndTime:'17:00',defaultFocusMinutes:50,bufferMinutes,daysAhead:days,fromDate:now});
    return {events,busyWindows:busyWindows.map(b=>({start:b.start.toISOString(),end:b.end.toISOString(),title:b.title,isAllDay:b.isAllDay})),availableSlots:availableSlots.map(s=>({start:s.start.toISOString(),end:s.end.toISOString(),durationMinutes:s.durationMinutes})),focusSuggestions,bufferMinutes};
  }
  checkMeetingOverlap(plannedMinutes:number,startAt?:string,bufferMinutes=5):MeetingOverlapWarning{
    const start=startAt?new Date(startAt):new Date(),lookAhead=new Date(start.getTime()+24*3600000);
    const events=this.db.prepare("SELECT * FROM p2_calendar_events WHERE end_at >= ? AND start_at <= ? AND status != 'cancelled' ORDER BY start_at").all(start.toISOString(),lookAhead.toISOString()) as CalendarEventItem[];
    const check=checkMeetingOverlap(events,start,plannedMinutes,bufferMinutes);
    return {
      hasOverlap: check.hasOverlap,
      conflictingMeeting: check.conflictingMeeting,
      bufferMinutes,
      message: check.message,
      warningMessage: check.message,
      safeFocusMinutes: check.conflictingMeeting?.safeFocusMinutes ?? 0
    };
  }
  async createFocusBlock(provider:Provider,startAt:string,durationMinutes:number,title='CaughtYouSlacking focus block',taskId?:string|null,bufferMinutes=5){
    assertProvider(provider);title=safeText(title,300,'focus block title');
    if(!Number.isFinite(durationMinutes)||durationMinutes<5||durationMinutes>240)throw new Error('Focus block duration must be between 5 and 240 minutes.');
    const start=new Date(startAt);if(!Number.isFinite(start.getTime())||start.getTime()<Date.now()-60000)throw new Error('Choose a future focus-block start time.');
    const overlap=this.checkMeetingOverlap(durationMinutes,startAt,bufferMinutes);
    if(overlap.hasOverlap&&overlap.conflictingMeeting)throw new Error(`Cannot schedule focus block: overlaps upcoming meeting "${overlap.conflictingMeeting.title}" (${overlap.message})`);
    const minutes=Math.floor(durationMinutes),end=new Date(start.getTime()+minutes*60000);const token=await this.accessToken(provider);
    const fullTitle=`[CaughtYouSlacking Focus] ${title}`;let remoteId='';
    if(provider==='google'){
      const res=await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({summary:fullTitle,description:'Scheduled focus block managed by CaughtYouSlacking desktop companion.',start:{dateTime:start.toISOString()},end:{dateTime:end.toISOString()},extendedProperties:taskId?{private:{cysTaskId:taskId}}:undefined})});
      const data=await res.json() as {id?:string;error?:{message:string}};if(!res.ok||!data.id)throw new Error(data.error?.message??'Could not create Google Calendar focus block.');remoteId=data.id;
    }else{
      const res=await fetch('https://graph.microsoft.com/v1.0/me/events',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({subject:fullTitle,body:{contentType:'text',content:'Scheduled focus block managed by CaughtYouSlacking desktop companion.'},start:{dateTime:start.toISOString(),timeZone:'UTC'},end:{dateTime:end.toISOString(),timeZone:'UTC'},showAs:'busy'})});
      const data=await res.json() as {id?:string;error?:{message:string}};if(!res.ok||!data.id)throw new Error(data.error?.message??'Could not create Outlook focus block.');remoteId=data.id;
    }
    const localId=`${provider}:${remoteId}`;
    this.db.prepare(`INSERT INTO p2_calendar_events(id,provider,provider_event_id,calendar_id,title,start_at,end_at,all_day,status,is_focus_block,task_id,prep_minutes,cleanup_minutes,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(provider,provider_event_id) DO UPDATE SET title=excluded.title,start_at=excluded.start_at,end_at=excluded.end_at,is_focus_block=1,task_id=excluded.task_id,updated_at=excluded.updated_at`)
      .run(localId,provider,remoteId,'primary',title,start.toISOString(),end.toISOString(),0,'confirmed',1,taskId??null,bufferMinutes,bufferMinutes,iso());
    if(taskId)this.db.prepare('UPDATE tasks SET due_at=?,updated_at=? WHERE id=?').run(start.toISOString(),iso(),taskId);
    return {id:localId,provider,remoteId,startAt:start.toISOString(),endAt:end.toISOString(),title};
  }
  async deleteCalendarFocusBlock(provider:Provider,eventId:string):Promise<void>{
    assertProvider(provider);const localId=eventId.includes(':')?eventId:`${provider}:${eventId}`;const remoteId=eventId.includes(':')?eventId.split(':')[1]!:eventId;
    try{
      const token=await this.accessToken(provider);
      if(provider==='google')await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(remoteId)}`,{method:'DELETE',headers:{Authorization:`Bearer ${token}`}});
      else await fetch(`https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(remoteId)}`,{method:'DELETE',headers:{Authorization:`Bearer ${token}`}});
    }catch{}
    this.db.prepare('DELETE FROM p2_calendar_events WHERE id=? OR (provider=? AND provider_event_id=?)').run(localId,provider,remoteId);
  }
  linkTaskToCalendar(taskId:string,calendarEventId:string):void{
    const task=this.db.prepare('SELECT id,title FROM tasks WHERE id=?').get(taskId) as {id:string;title:string}|undefined;if(!task)throw new Error('Task not found.');
    const event=this.db.prepare('SELECT id,start_at FROM p2_calendar_events WHERE id=?').get(calendarEventId) as {id:string;start_at:string}|undefined;if(!event)throw new Error('Calendar event not found.');
    this.db.prepare('UPDATE p2_calendar_events SET task_id=?,updated_at=? WHERE id=?').run(taskId,iso(),calendarEventId);
    this.db.prepare('UPDATE tasks SET due_at=?,updated_at=? WHERE id=?').run(event.start_at,iso(),taskId);
  }
  importTasksFromCalendar(eventIds:string[]):TaskRecord[]{
    const created:TaskRecord[]=[];
    for(const id of eventIds){
      const evt=this.db.prepare('SELECT * FROM p2_calendar_events WHERE id=?').get(id) as CalendarEventItem|undefined;if(!evt)continue;
      const durationMs=new Date(evt.end_at).getTime()-new Date(evt.start_at).getTime();const estimatedMinutes=Math.max(15,Math.round(durationMs/60000));const taskId=randomUUID(),now=iso();
      this.db.prepare("INSERT INTO tasks(id,title,description,priority,estimated_minutes,due_at,status,created_at,updated_at) VALUES(?,?,?,'medium',?,?,'todo',?,?)").run(taskId,evt.title,`Imported from ${evt.provider} calendar`,estimatedMinutes,evt.start_at,now,now);
      this.db.prepare('UPDATE p2_calendar_events SET task_id=?,updated_at=? WHERE id=?').run(taskId,now,id);
      const row=this.db.prepare('SELECT id, title, description, project_id as projectId, status, priority, estimated_minutes as estimatedMinutes, due_at as dueAt, parent_task_id as parentTaskId, sort_order as sortOrder, is_archived as isArchived, created_at as createdAt, updated_at as updatedAt, completed_at as completedAt FROM tasks WHERE id=?').get(taskId) as TaskRecord | undefined;
      if(row)created.push(row);
    }
    return created;
  }
  getTaskCalendarSyncPreview():TaskCalendarSyncItem[]{
    const linked=this.db.prepare("SELECT t.id as task_id,t.title as task_title,t.due_at as task_due_at,c.id as calendar_event_id,c.title as event_title,c.start_at as event_start_at,c.end_at as event_end_at FROM tasks t INNER JOIN p2_calendar_events c ON t.id=c.task_id WHERE c.status!='cancelled' ORDER BY c.start_at").all() as Array<{task_id:string;task_title:string;task_due_at:string|null;calendar_event_id:string;event_title:string;event_start_at:string;event_end_at:string}>;
    return linked.map(item=>{let hasTimeDrift=false,driftMinutes=0;if(item.task_due_at){driftMinutes=Math.round(Math.abs(new Date(item.task_due_at).getTime()-new Date(item.event_start_at).getTime())/60000);if(driftMinutes>5)hasTimeDrift=true;}return {taskId:item.task_id,taskTitle:item.task_title,calendarEventId:item.calendar_event_id,eventTitle:item.event_title,eventStartAt:item.event_start_at,eventEndAt:item.event_end_at,taskDueAt:item.task_due_at,hasTimeDrift,driftMinutes};});
  }
  disconnectCalendar(provider:Provider){assertProvider(provider);this.db.prepare("UPDATE p2_calendar_connections SET encrypted_access_token='',encrypted_refresh_token='',expires_at=NULL,connected=0,account_email='',display_name='',sync_token='',delta_link='',last_sync_at=NULL,last_error='' WHERE provider=?").run(provider);this.db.prepare('DELETE FROM p2_calendar_events WHERE provider=?').run(provider);this.db.prepare('DELETE FROM p2_calendar_sources WHERE provider=?').run(provider);}
  connectedCalendarProviders(): Provider[] {
    return this.db.prepare('SELECT provider FROM p2_calendar_connections WHERE connected=1 ORDER BY provider')
      .pluck().all() as Provider[];
  }
  async syncConnectedCalendars(){const providers=this.connectedCalendarProviders();const results:Array<{provider:Provider;ok:boolean;count?:number;error?:string}>=[];for(const provider of providers){try{const result=await this.syncCalendar(provider);results.push({provider,ok:true,count:result.synced});}catch(error){results.push({provider,ok:false,error:error instanceof Error?error.message:'Calendar sync failed.'});}}return results;}

  saveCustomization(input: P2CustomizationInput): P2CustomizationProfile {
    const config = validateCustomizationInput(input);
    const id = input.id ?? randomUUID();
    const name = typeof input.name === 'string' && input.name.trim()
      ? safeText(input.name, 80, 'profile name')
      : 'Custom Setup';
    const now = iso();

    this.db.prepare(
      `INSERT INTO p2_customization_profiles(id, name, config_json, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, config_json=excluded.config_json, updated_at=excluded.updated_at`
    ).run(id, name, JSON.stringify(config), now, now);

    const row = this.db.prepare('SELECT id, name, config_json, created_at, updated_at FROM p2_customization_profiles WHERE id=?').get(id) as { id: string; name: string; config_json: string; created_at: string; updated_at: string };
    return {
      id: row.id,
      name: row.name,
      config: json<any>(row.config_json, config),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  getDashboardLayout(): DashboardLayoutItem[] {
    const active = this.getActiveCustomization();
    if (active?.config.dashboardLayout) {
      try { return validateDashboardLayout(active.config.dashboardLayout); } catch { /* recover to saved layout below */ }
    }
    const saved = this.db.prepare("SELECT value FROM p2_config WHERE key='dashboard_layout'").get() as { value: string } | undefined;
    if (!saved) return structuredClone(DEFAULT_DASHBOARD_LAYOUT);
    try { return validateDashboardLayout(JSON.parse(saved.value)); } catch { return structuredClone(DEFAULT_DASHBOARD_LAYOUT); }
  }

  saveDashboardLayout(value: unknown): DashboardLayoutItem[] {
    const layout = validateDashboardLayout(value);
    const persist = this.db.transaction(() => {
      this.db.prepare("INSERT INTO p2_config(key,value) VALUES('dashboard_layout',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(layout));
      const active = this.getActiveCustomization();
      if (active) this.saveCustomization({ id: active.id, name: active.name, ...active.config, dashboardLayout: layout });
    });
    persist();
    return layout;
  }

  previewRoleCustomizationPreset(id: string) {
    const preset = getRoleCustomizationPreset(id);
    const preview = this.previewCustomization(toCustomizationInput(preset));
    this.pendingRolePresetPreview = { id: preset.id, at: Date.now() };
    return { preset, preview };
  }

  applyRoleCustomizationPreset(id: string): P2CustomizationProfile {
    const preset = getRoleCustomizationPreset(id);
    if (this.pendingRolePresetPreview?.id !== preset.id || Date.now() - this.pendingRolePresetPreview.at > 5 * 60_000) {
      throw new Error('Preview this role preset before applying it.');
    }
    const active = this.getActiveCustomization();
    const apply = this.db.transaction(() => {
      this.db.prepare("INSERT INTO p2_config(key,value) VALUES('previous_customization_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run(active?.id ?? '');
      const profile = this.saveCustomization({ ...toCustomizationInput(preset), dashboardLayout: this.getDashboardLayout() });
      this.activateCustomization(profile.id);
      if (this.roleStarterServices) {
        this.roleStarterServices.workspace.ensureRoleStarterPreset(preset.id, preset.name, preset.workspaceKind, preset.focusMinutes, preset.breakMinutes, preset.id === 'writer-designer' ? 'playful' : 'quiet');
        this.roleStarterServices.p1.ensureRoleStarterRitual(preset.id, preset.name, preset.ritualSuggestions);
      }
      return profile;
    });
    const profile = apply();
    this.pendingRolePresetPreview = null;
    return profile;
  }

  undoCustomizationPreset(): P2CustomizationProfile | null {
    const previous = this.db.prepare("SELECT value FROM p2_config WHERE key='previous_customization_id'").get() as { value: string } | undefined;
    if (!previous) throw new Error('There is no role preset change to undo.');
    const restore = this.db.transaction(() => {
      this.db.prepare("DELETE FROM p2_config WHERE key='previous_customization_id'").run();
      if (!previous.value) {
        this.db.prepare("DELETE FROM p2_config WHERE key='active_customization_id'").run();
        return null;
      }
      return this.activateCustomization(previous.value);
    });
    return restore();
  }

  activateCustomization(id: string): P2CustomizationProfile {
    const row = this.db.prepare('SELECT id, name, config_json, created_at, updated_at FROM p2_customization_profiles WHERE id=?').get(id) as { id: string; name: string; config_json: string; created_at: string; updated_at: string } | undefined;
    if (!row) throw new Error('Personalization profile not found.');
    this.db.prepare("INSERT INTO p2_config(key, value) VALUES('active_customization_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(id);
    return {
      id: row.id,
      name: row.name,
      config: json<any>(row.config_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  getActiveCustomization(): P2CustomizationProfile | null {
    const active = this.db.prepare("SELECT value FROM p2_config WHERE key='active_customization_id'").get() as { value: string } | undefined;
    if (!active?.value) return null;
    const row = this.db.prepare('SELECT id, name, config_json, created_at, updated_at FROM p2_customization_profiles WHERE id=?').get(active.value) as { id: string; name: string; config_json: string; created_at: string; updated_at: string } | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      config: json<any>(row.config_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  deleteCustomization(id: string): void {
    this.db.prepare('DELETE FROM p2_customization_profiles WHERE id=?').run(id);
    const active = this.db.prepare("SELECT value FROM p2_config WHERE key='active_customization_id'").get() as { value: string } | undefined;
    if (active?.value === id) {
      this.db.prepare("DELETE FROM p2_config WHERE key='active_customization_id'").run();
    }
  }

  renameCustomization(id: string, newName: string): P2CustomizationProfile {
    const name = safeText(newName, 80, 'profile name');
    const now = iso();
    const info = this.db.prepare('UPDATE p2_customization_profiles SET name=?, updated_at=? WHERE id=?').run(name, now, id);
    if (info.changes === 0) throw new Error('Personalization profile not found.');
    const row = this.db.prepare('SELECT id, name, config_json, created_at, updated_at FROM p2_customization_profiles WHERE id=?').get(id) as { id: string; name: string; config_json: string; created_at: string; updated_at: string };
    return {
      id: row.id,
      name: row.name,
      config: json<any>(row.config_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  duplicateCustomization(id: string): P2CustomizationProfile {
    const orig = this.db.prepare('SELECT id, name, config_json FROM p2_customization_profiles WHERE id=?').get(id) as { id: string; name: string; config_json: string } | undefined;
    if (!orig) throw new Error('Personalization profile not found.');
    const newId = randomUUID();
    const newName = `${orig.name} (Copy)`;
    const now = iso();
    this.db.prepare('INSERT INTO p2_customization_profiles(id, name, config_json, created_at, updated_at) VALUES(?, ?, ?, ?, ?)').run(newId, newName, orig.config_json, now, now);
    const row = this.db.prepare('SELECT id, name, config_json, created_at, updated_at FROM p2_customization_profiles WHERE id=?').get(newId) as { id: string; name: string; config_json: string; created_at: string; updated_at: string };
    return {
      id: row.id,
      name: row.name,
      config: json<any>(row.config_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  previewCustomization(idOrInput: string | P2CustomizationInput): CustomizationPreview {
    let targetConfig: any;
    let targetId = 'preview';
    let targetName = 'Preview Profile';

    if (typeof idOrInput === 'string') {
      const row = this.db.prepare('SELECT id, name, config_json FROM p2_customization_profiles WHERE id=?').get(idOrInput) as { id: string; name: string; config_json: string } | undefined;
      if (!row) throw new Error('Personalization profile not found.');
      targetConfig = json<any>(row.config_json, DEFAULT_CUSTOMIZATION_CONFIG);
      targetId = row.id;
      targetName = row.name;
    } else {
      targetConfig = validateCustomizationInput(idOrInput);
      targetId = idOrInput.id ?? 'preview';
      targetName = idOrInput.name ?? 'Preview Profile';
    }

    const currentEffective = this.getEffectiveCustomization().effective;
    return generateCustomizationPreview(currentEffective, targetConfig, targetId, targetName);
  }

  exportCustomization(id?: string): string {
    let profile: P2CustomizationProfile | null = null;
    if (id) {
      const row = this.db.prepare('SELECT id, name, config_json, created_at, updated_at FROM p2_customization_profiles WHERE id=?').get(id) as { id: string; name: string; config_json: string; created_at: string; updated_at: string } | undefined;
      if (!row) throw new Error('Personalization profile not found.');
      profile = {
        id: row.id,
        name: row.name,
        config: json<any>(row.config_json, DEFAULT_CUSTOMIZATION_CONFIG),
        createdAt: row.created_at,
        updatedAt: row.updated_at
      };
    } else {
      profile = this.getActiveCustomization();
      if (!profile) {
        profile = {
          id: 'effective-default',
          name: 'Current Settings',
          config: this.getEffectiveCustomization().effective,
          createdAt: iso(),
          updatedAt: iso()
        };
      }
    }
    const pkg = exportCustomizationPackage(profile);
    return JSON.stringify(pkg, null, 2);
  }

  importCustomization(jsonContent: string): P2CustomizationProfile {
    const res = importCustomizationPackage(jsonContent);
    if (!res.valid || !res.profile) {
      throw new Error(res.error || 'Invalid customization profile package.');
    }
    return this.saveCustomization({
      name: res.profile.name,
      ...res.profile.config
    });
  }

  getEffectiveCustomization(workspacePresetId?: string | null): EffectiveCustomizationResolution {
    const active = this.getActiveCustomization();

    const globalDefaults: Partial<P2CustomizationConfig> = {};
    try {
      const prof = this.db.prepare('SELECT default_focus_minutes, default_break_minutes, preferred_rhythm FROM user_profile LIMIT 1').get() as { default_focus_minutes?: number; default_break_minutes?: number } | undefined;
      if (prof) {
        if (prof.default_focus_minutes) globalDefaults.focusMinutes = prof.default_focus_minutes;
        if (prof.default_break_minutes) globalDefaults.breakMinutes = prof.default_break_minutes;
      }
      const prefs = Object.fromEntries(
        (this.db.prepare('SELECT key, value FROM scout_preferences').all() as Array<{ key: string; value: string }>).map(x => [x.key, json(x.value, null)])
      );
      if (prefs.reducedMotion !== undefined) globalDefaults.reducedMotion = Boolean(prefs.reducedMotion);
      if (prefs.highContrast !== undefined) globalDefaults.highContrast = Boolean(prefs.highContrast);
      if (prefs.textScale !== undefined && prefs.textScale !== null) globalDefaults.textScale = prefs.textScale;
      if (prefs.soundEnabled !== undefined) globalDefaults.soundEnabled = Boolean(prefs.soundEnabled);
    } catch {}

    let workspaceOverride: Partial<P2CustomizationConfig> | null = null;
    if (workspacePresetId) {
      try {
        const wsRow = this.db.prepare('SELECT config_json FROM workspace_presets WHERE id=?').get(workspacePresetId) as { config_json: string } | undefined;
        if (wsRow?.config_json) {
          const wsConfig = json<any>(wsRow.config_json, {});
          workspaceOverride = {};
          if (wsConfig.theme) workspaceOverride.theme = wsConfig.theme;
          if (wsConfig.focusMinutes) workspaceOverride.focusMinutes = wsConfig.focusMinutes;
          if (wsConfig.breakMinutes) workspaceOverride.breakMinutes = wsConfig.breakMinutes;
        }
      } catch {}
    }

    return resolveEffectiveCustomization(globalDefaults, active, workspaceOverride);
  }

  getAnalytics(options?: number | { days?: number; startDate?: string; endDate?: string }): P2Analytics {
    let span = 7;
    let since: string;
    let to: string;

    let timezone = 'UTC';
    try {
      const prof = this.db.prepare('SELECT timezone FROM user_profile LIMIT 1').get() as { timezone?: string } | undefined;
      if (prof?.timezone && isValidIanaTimezone(prof.timezone)) timezone = prof.timezone;
    } catch {}

    if (typeof options === 'number') {
      span = Math.max(1, Math.min(365, Math.floor(options)));
      to = iso();
      since = new Date(Date.now() - span * 86400000).toISOString();
    } else if (options && typeof options === 'object') {
      if (options.startDate && options.endDate) {
        const startIsDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(options.startDate);
        const endIsDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(options.endDate);
        if (startIsDateOnly && endIsDateOnly) {
          const start = getZonedDayRange(options.startDate, timezone);
          const end = getZonedDayRange(options.endDate, timezone);
          const startMs = Date.parse(start.startIso);
          const endExclusiveMs = Date.parse(end.endIso);
          if (!Number.isFinite(startMs) || !Number.isFinite(endExclusiveMs) || endExclusiveMs <= startMs) {
            throw new Error('Invalid analytics date range.');
          }
          since = start.startIso;
          // SQL filters are inclusive; use the last millisecond of the selected local day.
          to = new Date(endExclusiveMs - 1).toISOString();
          span = Math.max(1, Math.round((endExclusiveMs - startMs) / 86400000));
        } else {
          since = new Date(options.startDate).toISOString();
          to = new Date(options.endDate).toISOString();
          span = Math.max(1, Math.round((new Date(to).getTime() - new Date(since).getTime()) / 86400000));
        }
      } else {
        span = Math.max(1, Math.min(365, Math.floor(options.days ?? 7)));
        to = iso();
        since = new Date(Date.now() - span * 86400000).toISOString();
      }
    } else {
      span = 7;
      to = iso();
      since = new Date(Date.now() - span * 86400000).toISOString();
    }

    const prevTo = since;
    const prevSince = new Date(new Date(since).getTime() - span * 86400000).toISOString();

    const rawFocus = this.db.prepare(
      `SELECT id, task_id, task_title, started_at, ended_at, planned_minutes, accumulated_seconds, status, workspace_run_id
       FROM focus_sessions WHERE started_at >= ? AND started_at <= ? ORDER BY started_at ASC`
    ).all(since, to) as RawFocusSession[];

    const rawBreaks = this.db.prepare(
      `SELECT id, focus_session_id, kind, planned_minutes, accumulated_seconds, started_at, ended_at, status, COALESCE(outcome, 'rested') as outcome
       FROM break_sessions WHERE started_at >= ? AND started_at <= ? ORDER BY started_at ASC`
    ).all(since, to) as RawBreakSession[];

    const rawTasks = this.db.prepare(
      `SELECT t.id, t.title, t.project_id, p.name as project_name, t.priority, t.status, t.estimated_minutes, t.due_at, t.created_at, t.completed_at
       FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
       ORDER BY t.created_at ASC`
    ).all() as RawTask[];

    // A long review can stream one contiguous group at a time without sorting
    // the full year in a temporary B-tree. Short ranges use the timestamp index.
    const groupIndex = span >= 180 && this.storage ? 'INDEXED BY idx_activity_totals' : '';
    const rawActivitySegments = this.db.prepare(
      `SELECT app_name, category, SUM(duration_seconds) AS duration_seconds
       FROM activity_segments ${groupIndex} WHERE started_at >= ? AND started_at <= ?
       GROUP BY app_name, category`
    ).all(since, to) as RawActivitySegment[];

    const rawBrowserEvents = this.db.prepare(
      `SELECT domain, category, SUM(duration_seconds) AS duration_seconds, COALESCE(browser, 'chrome') AS browser
       FROM p2_browser_events WHERE started_at >= ? AND started_at <= ?
       GROUP BY domain, category, browser`
    ).all(since, to) as RawBrowserEvent[];

    const rawWorkspaceRuns = this.db.prepare(
      `SELECT id, preset_id, preset_name, task_title, focus_minutes, status, started_at
       FROM workspace_runs WHERE started_at >= ? AND started_at <= ? ORDER BY started_at DESC`
    ).all(since, to) as RawWorkspaceRun[];

    let rawDistractions: RawDistractionEvent[] = [];
    try {
      rawDistractions = this.db.prepare(
        `SELECT id, app_name, created_at, focus_session_id
         FROM distraction_events WHERE created_at >= ? AND created_at <= ? ORDER BY created_at ASC`
      ).all(since, to) as RawDistractionEvent[];
    } catch {}

    let rawRecoveries: RawRecoveryEvent[] = [];
    try {
      rawRecoveries = this.db.prepare(
        `SELECT id, app_name, action, outcome, created_at
         FROM recovery_events WHERE created_at >= ? AND created_at <= ? ORDER BY created_at ASC`
      ).all(since, to) as RawRecoveryEvent[];
    } catch {}

    const rawProjects = this.db.prepare(
      `SELECT id, name, status, color, created_at FROM projects ORDER BY name ASC`
    ).all() as RawProject[];

    const automation = this.db.prepare(
      `SELECT COUNT(*) as total,
              SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) as completed,
              SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) as failed
       FROM p2_automation_runs WHERE triggered_at >= ? AND triggered_at <= ?`
    ).get(since, to) as { total: number; completed: number; failed: number };

    const focus = {
      sessions: rawFocus.length,
      seconds: rawFocus.reduce((sum, s) => sum + Math.max(0, s.accumulated_seconds || 0), 0),
      completed: rawFocus.filter(s => s.status === 'completed').length
    };

    const breaks = {
      sessions: rawBreaks.length,
      seconds: rawBreaks.reduce((sum, b) => sum + Math.max(0, b.accumulated_seconds || 0), 0)
    };

    const tasksInPeriod = rawTasks.filter(t => (t.created_at >= since && t.created_at <= to) || (t.completed_at && t.completed_at >= since && t.completed_at <= to));
    const tasks = {
      total: tasksInPeriod.length,
      completed: tasksInPeriod.filter(t => t.status === 'completed').length
    };

    const appMap = new Map<string, { app_name: string; category: string; seconds: number }>();
    for (const a of rawActivitySegments) {
      const key = `${a.app_name}:${a.category}`;
      const cur = appMap.get(key) ?? { app_name: a.app_name, category: a.category, seconds: 0 };
      cur.seconds += Math.max(0, a.duration_seconds || 0);
      appMap.set(key, cur);
    }
    const apps = Array.from(appMap.values()).sort((a, b) => b.seconds - a.seconds).slice(0, 30);

    const webMap = new Map<string, { domain: string; category: string; seconds: number }>();
    for (const w of rawBrowserEvents) {
      const key = `${w.domain}:${w.category}`;
      const cur = webMap.get(key) ?? { domain: w.domain, category: w.category, seconds: 0 };
      cur.seconds += Math.max(0, w.duration_seconds || 0);
      webMap.set(key, cur);
    }
    const websites = Array.from(webMap.values()).sort((a, b) => b.seconds - a.seconds).slice(0, 30);

    const wsMap = new Map<string, { preset_name: string; runs: number; focus_minutes: number }>();
    for (const r of rawWorkspaceRuns) {
      const cur = wsMap.get(r.preset_name) ?? { preset_name: r.preset_name, runs: 0, focus_minutes: 0 };
      cur.runs++;
      cur.focus_minutes += Math.max(0, r.focus_minutes || 0);
      wsMap.set(r.preset_name, cur);
    }
    const workspaces = Array.from(wsMap.values()).sort((a, b) => b.runs - a.runs);

    const taskFocusMap = new Map<string, number>();
    for (const s of rawFocus) {
      if (s.task_id) {
        taskFocusMap.set(s.task_id, (taskFocusMap.get(s.task_id) ?? 0) + Math.max(0, s.accumulated_seconds || 0));
      }
    }
    const taskTime = rawTasks
      .map(t => ({
        id: t.id,
        title: t.title,
        status: t.status ?? 'todo',
        estimated_minutes: t.estimated_minutes ?? null,
        project_name: t.project_name ?? null,
        actual_seconds: taskFocusMap.get(t.id) ?? 0
      }))
      .filter(t => t.actual_seconds > 0 || (t.estimated_minutes !== null && t.estimated_minutes > 0))
      .sort((a, b) => b.actual_seconds - a.actual_seconds)
      .slice(0, 50);

    const projectTrends = calculateProjectTrends(rawProjects, rawTasks, rawFocus);
    const projects = projectTrends.map(p => ({
      id: p.id,
      name: p.name,
      tasks: p.totalTasks,
      completed: p.completedTasks,
      focus_seconds: p.focusSeconds
    }));

    const prevFocus = this.db.prepare(
      `SELECT COALESCE(SUM(accumulated_seconds), 0) as seconds, COUNT(*) as sessions
       FROM focus_sessions WHERE started_at >= ? AND started_at < ?`
    ).get(prevSince, prevTo) as { seconds: number; sessions: number };

    const prevBreaks = this.db.prepare(
      `SELECT COALESCE(SUM(accumulated_seconds), 0) as seconds
       FROM break_sessions WHERE started_at >= ? AND started_at < ?`
    ).get(prevSince, prevTo) as { seconds: number };

    const prevTasksCompleted = this.db.prepare(
      `SELECT COUNT(*) as completed FROM tasks WHERE completed_at >= ? AND completed_at < ?`
    ).get(prevSince, prevTo) as { completed: number };

    let prevDistractionsCount = 0;
    try {
      const prevDist = this.db.prepare(
        `SELECT COUNT(*) as count FROM distraction_events WHERE created_at >= ? AND created_at < ?`
      ).get(prevSince, prevTo) as { count: number };
      prevDistractionsCount = prevDist?.count || 0;
    } catch {}

    const estimateAccuracy = calculateEstimateAccuracy(rawTasks, rawFocus);
    const categoryBreakdown = calculateCategoryBreakdown(rawActivitySegments, rawBrowserEvents);
    const dailyTrend = calculateDailyTrend(since, to, rawFocus, rawBreaks, rawTasks, rawDistractions, timezone);
    const comparison = calculateComparison(
      {
        focusSeconds: focus.seconds,
        sessionsCount: focus.sessions,
        tasksCompleted: tasks.completed,
        breakSeconds: breaks.seconds,
        distractionsCount: rawDistractions.length
      },
      {
        focusSeconds: prevFocus.seconds,
        sessionsCount: prevFocus.sessions,
        tasksCompleted: prevTasksCompleted.completed,
        breakSeconds: prevBreaks.seconds,
        distractionsCount: prevDistractionsCount
      }
    );
    const restRhythm = calculateRestRhythm(rawBreaks, rawFocus);
    const distractionAnalysis = calculateDistractionAnalysis(rawDistractions, rawRecoveries, rawFocus);
    const workspacePerformance = calculateWorkspacePerformance(rawWorkspaceRuns);

    return {
      days: span,
      from: since,
      to,
      focus,
      breaks,
      tasks,
      apps,
      websites,
      workspaces,
      taskTime,
      projects,
      automation: {
        total: automation.total || 0,
        completed: automation.completed || 0,
        failed: automation.failed || 0
      },
      estimateAccuracy,
      categoryBreakdown,
      dailyTrend,
      comparison,
      restRhythm,
      distractionAnalysis,
      workspacePerformance,
      projectTrends,
      caveatText: FOREGROUND_OBSERVATION_CAVEAT
    };
  }

  csvReport(options?: number | { days?: number; dataset?: string; startDate?: string; endDate?: string }): string {
    const data = this.getAnalytics(options);
    const dataset = typeof options === 'object' ? (options.dataset || 'all') : 'all';

    let lines: string[] = [];

    if (dataset === 'focus') {
      lines.push(['id', 'task_title', 'started_at', 'ended_at', 'planned_minutes', 'actual_minutes', 'status', 'workspace_run_id'].join(','));
      const sessions = this.db.prepare(
        `SELECT id, task_title, started_at, ended_at, planned_minutes, accumulated_seconds, status, workspace_run_id
         FROM focus_sessions WHERE started_at >= ? AND started_at <= ? ORDER BY started_at ASC`
      ).all(data.from, data.to) as RawFocusSession[];
      for (const s of sessions) {
        lines.push([
          csv(s.id),
          csv(s.task_title),
          csv(s.started_at),
          csv(s.ended_at || ''),
          csv(s.planned_minutes),
          csv(Math.round(s.accumulated_seconds / 60)),
          csv(s.status),
          csv(s.workspace_run_id || '')
        ].join(','));
      }
    } else if (dataset === 'tasks') {
      lines.push(['task_id', 'title', 'project_name', 'status', 'priority', 'estimated_minutes', 'actual_minutes', 'variance_minutes', 'accuracy_class'].join(','));
      const items = data.estimateAccuracy?.items || [];
      for (const t of items) {
        lines.push([
          csv(t.taskId),
          csv(t.title),
          csv(t.projectName || ''),
          csv(t.status),
          csv(t.priority),
          csv(t.estimatedMinutes ?? ''),
          csv(t.actualMinutes),
          csv(t.varianceMinutes ?? ''),
          csv(t.accuracyClass)
        ].join(','));
      }
    } else if (dataset === 'apps') {
      lines.push(['application', 'category', 'seconds', 'minutes'].join(','));
      for (const a of data.apps) {
        lines.push([csv(a.app_name), csv(a.category), csv(a.seconds), csv(Math.round(a.seconds / 60))].join(','));
      }
    } else if (dataset === 'websites') {
      lines.push(['domain', 'category', 'seconds', 'minutes'].join(','));
      for (const w of data.websites) {
        lines.push([csv(w.domain), csv(w.category), csv(w.seconds), csv(Math.round(w.seconds / 60))].join(','));
      }
    } else if (dataset === 'workspaces') {
      lines.push(['preset_name', 'runs', 'focus_minutes'].join(','));
      for (const ws of data.workspaces) {
        lines.push([csv(ws.preset_name), csv(ws.runs), csv(ws.focus_minutes)].join(','));
      }
    } else {
      // Default: Multi-section CSV report
      lines = [
        ['section', 'name', 'category_or_project', 'seconds_or_actual', 'count_or_estimate'].join(','),
        ['summary', 'focus_sessions', 'Focus time', String(data.focus.seconds), String(data.focus.sessions)].map(csv).join(','),
        ['summary', 'completed_sessions', 'Focus completion', String(data.focus.completed), ''].map(csv).join(','),
        ['summary', 'break_sessions', 'Break time', String(data.breaks.seconds), String(data.breaks.sessions)].map(csv).join(','),
        ['summary', 'tasks_completed', 'Tasks', '', `${data.tasks.completed}/${data.tasks.total}`].map(csv).join(','),
        ...data.apps.map(x => ['application', x.app_name, x.category, String(x.seconds), ''].map(csv).join(',')),
        ...data.websites.map(x => ['website', x.domain, x.category, String(x.seconds), ''].map(csv).join(',')),
        ...data.workspaces.map(x => ['workspace', x.preset_name, '', String(x.focus_minutes * 60), String(x.runs)].map(csv).join(',')),
        ...(data.taskTime as Array<{ title: string; project_name: string | null; estimated_minutes: number | null; actual_seconds: number }>).map(x =>
          ['task', x.title, x.project_name ?? '', String(x.actual_seconds), x.estimated_minutes !== null ? String(x.estimated_minutes) : ''].map(csv).join(',')
        ),
        ...data.projects.map(x => ['project', x.name, '', String(x.focus_seconds), String(x.tasks)].map(csv).join(','))
      ];
    }

    return `\uFEFF${lines.join('\r\n')}`;
  }

  exportAllData(): DataExportPackage {
    const TABLES = [
      'user_profile', 'tasks', 'projects', 'daily_plan_items', 'breadcrumbs', 'task_history', 'idle_segments', 'focus_sessions', 'break_sessions',
      'session_reflections', 'break_reflections', 'mood_checkins', 'activity_segments', 'app_rules',
      'distraction_events', 'recovery_events', 'workspace_presets', 'workspace_runs',
      'p1_journal', 'p1_rituals', 'p1_ritual_completions', 'p1_unlocks', 'p1_weekly_reviews', 'p1_preferences',
      'p2_automations', 'p2_automation_runs', 'p2_workspace_apps', 'p2_website_rules', 'p2_website_exceptions',
      'p2_browser_events', 'p2_protection_profiles', 'p2_protection_rules', 'p2_protection_history',
      'p2_calendar_events', 'p2_calendar_sources', 'p2_customization_profiles'
    ];

    let timezone = 'UTC';
    try {
      const prof = this.db.prepare('SELECT timezone FROM user_profile LIMIT 1').get() as { timezone?: string } | undefined;
      if (prof?.timezone) timezone = prof.timezone;
    } catch {}

    const pkg: DataExportPackage = {
      formatVersion: '2.0.0',
      appVersion: '0.3.0',
      exportedAt: iso(),
      timezone,
      recordCounts: {},
      tables: {}
    };

    for (const table of TABLES) {
      try {
        const rows = this.db.prepare(`SELECT * FROM ${table}`).all();
        pkg.tables[table] = redactWorkspace(table, rows as Record<string, unknown>[]);
        pkg.recordCounts[table] = rows.length;
      } catch {
        pkg.tables[table] = [];
        pkg.recordCounts[table] = 0;
      }
    }

    // Include calendar connections with REDACTED secrets (never export tokens)
    try {
      const connections = this.db.prepare('SELECT * FROM p2_calendar_connections').all() as Array<Record<string, unknown>>;
      const sanitized = connections.map(c => ({
        ...c,
        encrypted_access_token: '',
        encrypted_refresh_token: ''
      }));
      pkg.tables['p2_calendar_connections'] = sanitized;
      pkg.recordCounts['p2_calendar_connections'] = sanitized.length;
    } catch {}

    // Exclude pairing credentials and transient OAuth state (including the PKCE verifier).
    try {
      const configs = this.db.prepare("SELECT key, value FROM p2_config WHERE key NOT IN ('browser_pairing_token', 'secret_token') AND key NOT LIKE 'oauth_%'").all() as Array<{ key: string; value: string }>;
      pkg.tables['p2_config'] = configs;
      pkg.recordCounts['p2_config'] = configs.length;
    } catch {}

    return pkg;
  }

  previewDataImport(jsonContent: string): DataImportPreviewResult {
    let pkg: any;
    try {
      pkg = JSON.parse(jsonContent);
    } catch {
      return {
        valid: false,
        formatVersion: '',
        exportedAt: '',
        tables: [],
        totalRecords: 0,
        totalNew: 0,
        totalUpdates: 0,
        totalConflicts: 0,
        warnings: ['File content is not valid JSON.']
      };
    }

    if (!pkg || typeof pkg !== 'object' || !pkg.tables || typeof pkg.tables !== 'object') {
      return {
        valid: false,
        formatVersion: String(pkg?.formatVersion ?? ''),
        exportedAt: String(pkg?.exportedAt ?? ''),
        tables: [],
        totalRecords: 0,
        totalNew: 0,
        totalUpdates: 0,
        totalConflicts: 0,
        warnings: ['Invalid data export package structure. "tables" object is missing.']
      };
    }

    const warnings: string[] = [];
    if (pkg.formatVersion !== '2.0.0') {
      warnings.push(`File format version "${pkg.formatVersion}" differs from current version "2.0.0". Compatible fields will be imported.`);
    }

    const previewItems: DataImportPreviewItem[] = [];
    let totalRecords = 0;
    let totalNew = 0;
    let totalUpdates = 0;
    let totalConflicts = 0;

    for (const [tableName, rows] of Object.entries(pkg.tables)) {
      if (!Array.isArray(rows)) continue;
      const incomingCount = rows.length;
      if (incomingCount === 0) continue;

      if (!canImportWork(tableName, rows)) {
        warnings.push('Skipped ' + tableName + '. Import accepts work records and closed sessions only. Use a trusted database backup for device settings and applications.');
        continue;
      }
      totalRecords += incomingCount;

      const tableExists = this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tableName);
      if (!tableExists) {
        warnings.push(`Table "${tableName}" does not exist in local schema and will be skipped.`);
        previewItems.push({
          table: tableName,
          incomingCount,
          toInsert: 0,
          toUpdate: 0,
          identical: 0,
          conflicts: incomingCount
        });
        totalConflicts += incomingCount;
        continue;
      }

      const pks = (this.db.pragma(`table_info(${tableName})`) as Array<{ name: string; pk: number }>)
        .filter(col => col.pk > 0)
        .map(col => col.name);
      if (!pks.length) pks.push('id');
      const lookup = this.db.prepare(`SELECT * FROM ${tableName} WHERE ${pks.map(k => k + ' = ?').join(' AND ')}`);

      let toInsert = 0;
      let toUpdate = 0;
      let identical = 0;
      let conflicts = 0;

      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const existing = lookup.get(...pks.map(k => row[k])) as Record<string, unknown> | undefined;
        if (!existing) {
          toInsert++;
        } else {
          let diff = false;
          let conflictDetected = false;
          for (const [k, v] of Object.entries(row)) {
            if (existing[k] !== undefined && existing[k] !== v) {
              diff = true;
              if (k === 'status' && existing[k] === 'completed' && v !== 'completed') {
                conflictDetected = true;
              }
            }
          }
          if (conflictDetected) {
            conflicts++;
          } else if (diff) {
            toUpdate++;
          } else {
            identical++;
          }
        }
      }

      previewItems.push({
        table: tableName,
        incomingCount,
        toInsert,
        toUpdate,
        identical,
        conflicts
      });

      totalNew += toInsert;
      totalUpdates += toUpdate;
      totalConflicts += conflicts;
    }

    return {
      valid: true,
      formatVersion: String(pkg.formatVersion || '2.0.0'),
      exportedAt: String(pkg.exportedAt || ''),
      tables: previewItems,
      totalRecords,
      totalNew,
      totalUpdates,
      totalConflicts,
      warnings
    };
  }

  async executeDataImport(jsonContent: string, mode: 'merge' | 'replace' = 'merge'): Promise<DataImportExecutionResult> {
    const preview = this.previewDataImport(jsonContent);
    if (!preview.valid || !preview.totalRecords) throw new Error('No supported work records to import.');
    const pkg = JSON.parse(jsonContent);
    if (!this.storage) throw new Error('A local backup is required before importing.');
    const backup = await this.storage.createBackup();
    if (!backup.isVerified || !this.storage.verifyBackup(backup.filePath).valid) throw new Error('The safety backup could not be verified. No changes were made.');
    const preImportBackupPath = backup.filePath;
    let recordsInserted = 0;
    let recordsUpdated = 0;
    const tablesAffected: string[] = [];

    const importTx = this.db.transaction(() => {
      // A timer or routine may have started while the safety backup was being written.
      const active = this.db.prepare(`
        SELECT 1 FROM focus_sessions WHERE status IN ('running','paused')
        UNION ALL SELECT 1 FROM break_sessions WHERE status IN ('running','paused')
        UNION ALL SELECT 1 FROM routine_runs WHERE status IN ('running','paused') LIMIT 1
      `).get();
      if (active) throw new Error('Finish active work before importing records.');
      for (const [tableName, rows] of Object.entries(pkg.tables)) {
        if (!Array.isArray(rows) || rows.length === 0 || !canImportWork(tableName, rows)) continue;
        if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(tableName)) continue;
        if (mode === 'replace') this.db.prepare(`DELETE FROM ${tableName}`).run();
        const colsInfo = this.db.pragma(`table_info(${tableName})`) as Array<{ name: string; pk: number }>;
        const validCols = new Set(colsInfo.map(c => c.name));
        const pks = colsInfo.filter(c => c.pk > 0).map(c => c.name);
        const keyColumns = pks.length ? pks : ['id'];
        const lookup = this.db.prepare(`SELECT 1 FROM ${tableName} WHERE ${keyColumns.map(k => k + ' = ?').join(' AND ')}`);

        let tableTouched = false;

        for (const row of rows) {
          if (!row || typeof row !== 'object') continue;
          const filteredRow: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(row)) {
            if (validCols.has(k)) {
              filteredRow[k] = v;
            }
          }

          const colNames = Object.keys(filteredRow);
          if (colNames.length === 0) continue;

          const placeholders = colNames.map(() => '?').join(', ');
          const values = colNames.map(k => filteredRow[k]);

          const exists = Boolean(lookup.get(...keyColumns.map(k => filteredRow[k])));

          const updateClauses = colNames
            .filter(c => !pks.includes(c))
            .map(c => `${c} = excluded.${c}`)
            .join(', ');

          if (updateClauses.length > 0 && pks.length > 0) {
            const sql = `INSERT INTO ${tableName} (${colNames.join(', ')}) VALUES (${placeholders})
                         ON CONFLICT(${pks.join(', ')}) DO UPDATE SET ${updateClauses}`;
            this.db.prepare(sql).run(...values);
          } else {
            const sql = `INSERT OR REPLACE INTO ${tableName} (${colNames.join(', ')}) VALUES (${placeholders})`;
            this.db.prepare(sql).run(...values);
          }

          if (exists) {
            recordsUpdated++;
          } else {
            recordsInserted++;
          }
          tableTouched = true;
        }

        if (tableTouched) {
          tablesAffected.push(tableName);
        }
      }
    });

    importTx();

    return {
      success: true,
      importedAt: iso(),
      recordsInserted,
      recordsUpdated,
      tablesAffected,
      preImportBackupPath
    };
  }

  listDatabaseBackups(): DatabaseBackupItem[] {
    if (this.storage) return this.storage.listBackups();
    return [];
  }

  async createDatabaseBackup(customPath?: string): Promise<string> {
    if (this.storage) {
      const res = await this.storage.createBackup(customPath);
      return res.filePath;
    }
    throw new Error('Database storage service is not available for backup.');
  }

  verifyBackup(filePath: string): BackupVerificationResult {
    if (this.storage) return this.storage.verifyBackup(filePath);
    return {
      valid: false,
      integrity: 'storage_unavailable',
      tablesCount: 0,
      schemaVersion: 0,
      sizeBytes: 0,
      error: 'Storage unavailable.'
    };
  }

  stageDatabaseRestore(filePath: string): StagedRestoreResult {
    if (this.storage) {
      const active = this.db.prepare(`
        SELECT
          EXISTS(SELECT 1 FROM focus_sessions WHERE status IN ('running','paused')) OR
          EXISTS(SELECT 1 FROM break_sessions WHERE status IN ('running','paused')) OR
          EXISTS(SELECT 1 FROM routine_runs WHERE status IN ('running','paused')) AS has_active_work
      `).get() as { has_active_work: number };
      if (active.has_active_work) {
        throw new Error('Finish or end active focus, break, and routine sessions before staging a database restore.');
      }
      this.stagedRestorePreview = this.storage.stageRestore(filePath);
      return this.stagedRestorePreview;
    }
    throw new Error('Database storage service is not available for restore.');
  }

  confirmStagedDatabaseRestore(): StagedRestoreResult {
    if (!this.storage || !this.stagedRestorePreview?.requiresConfirmation) {
      throw new Error('Review a valid backup and its table counts before confirming restore.');
    }
    const active = this.db.prepare(`
      SELECT
        EXISTS(SELECT 1 FROM focus_sessions WHERE status IN ('running','paused')) OR
        EXISTS(SELECT 1 FROM break_sessions WHERE status IN ('running','paused')) OR
        EXISTS(SELECT 1 FROM routine_runs WHERE status IN ('running','paused')) AS has_active_work
    `).get() as { has_active_work: number };
    if (active.has_active_work) {
      throw new Error('Finish or end active focus, break, and routine sessions before confirming a database restore.');
    }
    const preview = this.stagedRestorePreview;
    const confirmed = this.storage.confirmRestore(preview.stagedPath);
    this.stagedRestorePreview = null;
    return { ...preview, ...confirmed, sourcePath: preview.sourcePath, recordCounts: preview.recordCounts };
  }

  cancelStagedRestore(): boolean {
    if (this.storage) {
      this.stagedRestorePreview = null;
      return this.storage.cancelStagedRestore();
    }
    return false;
  }
}
function csv(value:unknown){const text=String(value??'');return `"${text.replaceAll('"','""')}"`;}
