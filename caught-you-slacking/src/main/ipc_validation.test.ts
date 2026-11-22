import { describe, expect, it } from 'vitest';
import {
  taskInputSchema,
  taskUpdateSchema,
  profileSchema,
  startFocusSchema,
  breakStartSchema,
  ruleInputSchema,
  workspaceConfigSchema,
  dailyPlanSchema
} from '../shared/validation.js';

describe('IPC Validation Schemas', () => {
  it('enforces strict boundary and rejects unexpected properties in taskInputSchema', () => {
    const valid = {
      title: 'Valid task title',
      description: 'Some notes',
      priority: 'high' as const,
      estimatedMinutes: 45
    };
    expect(taskInputSchema.safeParse(valid).success).toBe(true);

    // Reject unknown/injected properties (strict check)
    const injected = { ...valid, maliciousProperty: 'drop table tasks;' };
    const result = taskInputSchema.safeParse(injected);
    expect(result.success).toBe(false);

    // Reject title exceeding max length
    expect(taskInputSchema.safeParse({ title: 'A'.repeat(200) }).success).toBe(false);

    // Reject empty title
    expect(taskInputSchema.safeParse({ title: '   ' }).success).toBe(false);
  });

  it('validates UUIDs in task update and rejection of invalid identifiers', () => {
    expect(taskUpdateSchema.safeParse({ id: 'invalid-id' }).success).toBe(false);
    expect(taskUpdateSchema.safeParse({ id: '11111111-2222-4333-8444-555555555555', status: 'completed' }).success).toBe(true);
  });

  it('validates focus session limits and durations', () => {
    // 0 minutes is rejected
    expect(startFocusSchema.safeParse({ taskTitle: 'Task', plannedMinutes: 0 }).success).toBe(false);

    // >240 minutes is rejected
    expect(startFocusSchema.safeParse({ taskTitle: 'Task', plannedMinutes: 300 }).success).toBe(false);

    // Valid focus
    expect(startFocusSchema.safeParse({ taskTitle: 'Task', plannedMinutes: 25 }).success).toBe(true);
  });

  it('validates break duration limits', () => {
    expect(breakStartSchema.safeParse({ plannedMinutes: 0 }).success).toBe(false);
    expect(breakStartSchema.safeParse({ plannedMinutes: 120 }).success).toBe(false);
    expect(breakStartSchema.safeParse({ plannedMinutes: 15, kind: 'short' }).success).toBe(true);
  });

  it('validates rule app name and category', () => {
    expect(ruleInputSchema.safeParse({ appName: 'code.exe', category: 'productive' }).success).toBe(true);
    expect(ruleInputSchema.safeParse({ appName: '', category: 'productive' }).success).toBe(false);
    expect(ruleInputSchema.safeParse({ appName: 'code.exe', category: 'malicious' as never }).success).toBe(false);
  });

  it('validates daily plan date formats', () => {
    expect(dailyPlanSchema.safeParse({ date: '2026-03-31', primaryTaskId: null, taskIds: [] }).success).toBe(true);
    expect(dailyPlanSchema.safeParse({ date: '31-03-2026', primaryTaskId: null, taskIds: [] }).success).toBe(false);
  });

  it('validates profile time regexes', () => {
    const validProfile = {
      preferredName: 'Vikas',
      userType: 'developer' as const,
      currentGoal: 'Ship P0.0',
      workingDays: [1, 2, 3, 4, 5],
      workStartTime: '09:00',
      workEndTime: '18:00',
      breakStartTime: '13:00',
      breakEndTime: '14:00',
      quietStartTime: '12:00',
      quietEndTime: '13:00',
      timezone: 'Asia/Kolkata',
      communicationStyle: 'gentle' as const,
      interactionFrequency: 'normal' as const
    };
    expect(profileSchema.safeParse(validProfile).success).toBe(true);

    // Invalid time
    expect(profileSchema.safeParse({ ...validProfile, workStartTime: '25:99' }).success).toBe(false);
  });

  it('validates workspace config fields', () => {
    const validConfig = {
      name: 'Deep Work',
      kind: 'coding' as const,
      intentionTemplate: 'Focus on coding',
      focusMinutes: 25,
      breakMinutes: 5,
      longBreakMinutes: 15,
      longBreakEvery: 4,
      idePath: 'C:\\Program Files\\VSCode\\Code.exe',
      projectPath: 'C:\\Projects\\App',
      terminalPath: 'wt.exe',
      docsUrl: 'https://docs.local',
      scoutMode: 'playful' as const
    };
    expect(workspaceConfigSchema.safeParse(validConfig).success).toBe(true);

    // Scout mode invalid
    expect(workspaceConfigSchema.safeParse({ ...validConfig, scoutMode: 'hyper' as never }).success).toBe(false);
  });
});
