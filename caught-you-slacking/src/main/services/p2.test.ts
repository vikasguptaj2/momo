import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { P2Service } from './p2.js';

const dbs: Database.Database[] = [];
function service() {
  const db = new Database(':memory:'); dbs.push(db);
  return new P2Service(db, { encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value,'base64').toString('utf8') });
}
afterEach(() => { for (const db of dbs.splice(0)) db.close(); });

describe('P2 local productivity services', () => {
  it('creates scheduled automation records with an explicit permission boundary', () => {
    const p2 = service();
    expect(() => p2.saveAutomation({ name:'Start focus', frequency:'daily', action:{type:'focus',taskTitle:'Study',plannedMinutes:50} })).toThrow(/permission/i);
    const saved = p2.saveAutomation({ name:'Morning nudge', frequency:'daily', timeOfDay:'08:30', action:{type:'notify',message:'Start small.'} }) as {id:string;next_run_at:string};
    expect(saved.id).toBeTruthy(); expect(new Date(saved.next_run_at).getTime()).toBeGreaterThan(Date.now()-1000);
  });
  it('records only normalized domains and categorizes subdomains', () => {
    const p2 = service();
    p2.saveWebsiteRule({ domain:'https://example.com/path', category:'productive', action:'track' });
    const result = p2.recordBrowserEvent({ domain:'docs.example.com', durationSeconds:42 });
    expect(result.accepted).toBe(true);
    const state = p2.getState();
    expect(state.browserEvents).toHaveLength(1);
    expect((state.browserEvents[0] as {domain:string}).domain).toBe('docs.example.com');
    expect((state.browserEvents[0] as {category:string}).category).toBe('productive');
  });
  it('only exposes website block rules when a blocking profile is enabled', () => {
    const db = new Database(':memory:'); dbs.push(db);
    const p2 = new P2Service(db, { encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value,'base64').toString('utf8') });
    p2.saveWebsiteRule({ domain:'social.example', category:'distracting', action:'block' });
    expect(p2.getBrowserRules().blockedDomains).toHaveLength(0);
    const profile = p2.saveProtectionProfile({ name:'Study', mode:'block-websites', enabled:true }) as {id:string};
    db.prepare("INSERT INTO focus_sessions(id,task_title,started_at,planned_minutes,status) VALUES('focus-active','Study task',?,25,'running')").run(new Date().toISOString());
    expect(p2.getBrowserRules().blockedDomains).toContain('social.example');
    p2.setProtectionEnabled(profile.id,false);
    expect(p2.getBrowserRules().blockedDomains).toHaveLength(0);
  });
  it('rejects destructive application termination rules', () => {
    const p2 = service();
    const profile = p2.saveProtectionProfile({ name:'Gentle', mode:'warn', enabled:true }) as {id:string};
    expect(() => p2.saveProtectionRule({ profileId:profile.id, entityType:'application', pattern:'Discord.exe', action:'block' })).toThrow(/not implemented/i);
  });
  it('creates customizable profiles and analytics snapshots', () => {
    const p2 = service();
    p2.saveCustomization({ name:'Work', theme:'midnight', scoutScale:100, showScout:true, reducedMotion:false, soundEnabled:true, focusMinutes:50, breakMinutes:10 });
    expect(p2.getState().customizationProfiles).toHaveLength(1);
    expect(p2.getAnalytics(30).days).toBe(30);
  });
});
