import React, { useEffect, useRef, useState } from 'react';
import { X, Keyboard, Command, Sparkles, Compass, Focus, Volume2, ShieldCheck } from 'lucide-react';

/**
 * Screen Reader Announcement Store and Event System
 */
type AnnouncementListener = (message: string, priority: 'polite' | 'assertive') => void;
const listeners = new Set<AnnouncementListener>();
let lastPoliteAnnouncement = { text: '', timestamp: 0 };
let lastAssertiveAnnouncement = { text: '', timestamp: 0 };

/**
 * Dispatches an accessible screen-reader announcement without spamming.
 * Identical announcements within 2.5 seconds are debounced.
 */
export function announce(message: string, priority: 'polite' | 'assertive' = 'polite'): void {
  const trimmed = message.trim();
  if (!trimmed) return;

  const now = Date.now();
  const last = priority === 'assertive' ? lastAssertiveAnnouncement : lastPoliteAnnouncement;

  // Rate limit duplicate messages
  if (last.text === trimmed && now - last.timestamp < 2500) {
    return;
  }

  if (priority === 'assertive') {
    lastAssertiveAnnouncement = { text: trimmed, timestamp: now };
  } else {
    lastPoliteAnnouncement = { text: trimmed, timestamp: now };
  }

  listeners.forEach(fn => fn(trimmed, priority));
}

/**
 * Global Live Region Component to be mounted at the top level of the application.
 */
export function AriaLiveRegion() {
  const [politeText, setPoliteText] = useState('');
  const [assertiveText, setAssertiveText] = useState('');
  const clearPoliteRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearAssertiveRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handler: AnnouncementListener = (msg, priority) => {
      if (priority === 'assertive') {
        setAssertiveText(msg);
        if (clearAssertiveRef.current) clearTimeout(clearAssertiveRef.current);
        clearAssertiveRef.current = setTimeout(() => setAssertiveText(''), 6000);
      } else {
        setPoliteText(msg);
        if (clearPoliteRef.current) clearTimeout(clearPoliteRef.current);
        clearPoliteRef.current = setTimeout(() => setPoliteText(''), 6000);
      }
    };

    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      if (clearPoliteRef.current) clearTimeout(clearPoliteRef.current);
      if (clearAssertiveRef.current) clearTimeout(clearAssertiveRef.current);
    };
  }, []);

  return (
    <>
      <div
        id="cys-live-polite"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {politeText}
      </div>
      <div
        id="cys-live-assertive"
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
      >
        {assertiveText}
      </div>
    </>
  );
}

/**
 * Keyboard Shortcuts Hook with typing protection.
 * Prevents shortcuts from intercepting text inputs, textareas, or contentEditable elements.
 */
export function useKeyboardShortcuts(
  shortcuts: Record<string, (e: KeyboardEvent) => void>,
  isEnabled = true
) {
  useEffect(() => {
    if (!isEnabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const tagName = target.tagName;
      const isInput = tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || target.isContentEditable;

      // Escape key should work even in inputs to dismiss/blur
      if (e.key === 'Escape') {
        const escapeHandler = shortcuts['Escape'];
        if (escapeHandler) {
          escapeHandler(e);
          return;
        }
      }

      // If user is actively typing, never hijack their keystrokes
      if (isInput) {
        return;
      }

      // Match shortcut combination
      let combo = '';
      if (e.altKey) combo += 'Alt+';
      if (e.ctrlKey) combo += 'Ctrl+';
      if (e.shiftKey && e.key !== '?') combo += 'Shift+';

      combo += e.key;

      const handler = shortcuts[combo] ?? shortcuts[e.key];
      if (handler) {
        handler(e);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [shortcuts, isEnabled]);
}

/**
 * Focus Trap and Restoration Hook for Accessible Modal Dialogs.
 * Traps Tab and Shift+Tab within the modal container.
 * Automatically restores focus to the triggering element when the modal is closed.
 */
export function useFocusTrap<T extends HTMLElement>(
  containerRef: React.RefObject<T | null>,
  isOpen: boolean,
  onClose?: () => void
) {
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    // Save triggering element
    triggerRef.current = document.activeElement as HTMLElement | null;

    const container = containerRef.current;
    if (!container) return;

    // Query all focusable elements
    const focusableSelectors = [
      'a[href]',
      'button:not([disabled])',
      'textarea:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      '[tabindex]:not([tabindex="-1"])'
    ].join(', ');

    const getFocusable = () => Array.from(container.querySelectorAll<HTMLElement>(focusableSelectors))
      .filter(el => el.offsetParent !== null || el.offsetWidth > 0 || el.offsetHeight > 0);

    const focusables = getFocusable();
    if (focusables.length > 0) {
      // Focus first interactive element or container
      setTimeout(() => {
        focusables[0]?.focus();
      }, 50);
    } else {
      container.focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
        return;
      }

      if (e.key !== 'Tab') return;

      const currentFocusables = getFocusable();
      if (currentFocusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = currentFocusables[0];
      const last = currentFocusables[currentFocusables.length - 1];
      if (!first || !last) {
        e.preventDefault();
        return;
      }

      if (e.shiftKey) {
        // Shift + Tab: if on first, cycle to last
        if (document.activeElement === first || !container.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        // Tab: if on last, cycle to first
        if (document.activeElement === last || !container.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      // Restore focus on close
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus();
      }
    };
  }, [isOpen, containerRef, onClose]);
}

/**
 * Accessible Modal Wrapper Component with full focus trapping, Escape handling,
 * and ARIA modal semantics.
 */
export function AccessibleModal({
  isOpen,
  onClose,
  title,
  ariaLabel,
  children,
  maxWidth = '580px'
}: {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  ariaLabel?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  const headingId = title ? `cys-dialog-title-${Math.random().toString(36).slice(2, 7)}` : undefined;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(5, 7, 18, 0.72)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '16px'
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-label={!title ? ariaLabel : undefined}
        tabIndex={-1}
        className="panel cys-accessible-modal"
        style={{
          width: '100%',
          maxWidth,
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: '16px',
          background: 'var(--paper, #171b38)',
          border: '1px solid var(--line, #3c4267)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.65)',
          padding: '24px',
          position: 'relative',
          outline: 'none'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
          {title ? (
            <h2 id={headingId} style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--ink, #fff)' }}>
              {title}
            </h2>
          ) : <div />}
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
            title="Close dialog (Escape)"
            style={{ flex: 'none', marginLeft: '12px' }}
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Discoverable Keyboard Shortcuts Help Modal
 */
export function KeyboardShortcutsModal({
  isOpen,
  onClose
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const shortcutGroups = [
    {
      title: 'General Navigation',
      icon: Compass,
      items: [
        { keys: ['?'], description: 'Open this keyboard shortcuts cheat-sheet' },
        { keys: ['Escape'], description: 'Close modals, dismiss alerts, or cancel actions' },
        { keys: ['Alt', '1'], description: 'Jump to Today' },
        { keys: ['Alt', '2'], description: 'Jump to Missions & project board' },
        { keys: ['Alt', '3'], description: 'Jump to Routines & check-ins' },
        { keys: ['Alt', '4'], description: 'Jump to Focus room' },
        { keys: ['Alt', '5'], description: 'Jump to Workspaces' },
        { keys: ['Alt', '6'], description: 'Jump to Scout companion page' },
        { keys: ['Alt', '7'], description: 'Jump to Scout Local Memory & Basecamp' },
        { keys: ['Alt', '8'], description: 'Jump to reminders and automation' }
      ]
    },
    {
      title: 'Focus Room & Tracking',
      icon: Focus,
      items: [
        { keys: ['Space'], description: 'Pause or resume active focus session (when not in a text box)' },
        { keys: ['Alt', 'T'], description: 'Toggle activity tracking on or off' },
        { keys: ['Alt', 'M'], description: 'Hold to speak while chatting with Scout' },
        { keys: ['Alt', 'C'], description: 'Open or focus floating Scout companion window' }
      ]
    },
    {
      title: 'Companion Gestures (Companion Window)',
      icon: Sparkles,
      items: [
        { keys: ['1'], description: 'Gentle pet interaction with Scout' },
        { keys: ['2'], description: 'High-five celebration gesture' },
        { keys: ['3'], description: 'Stretch & breathe together' },
        { keys: ['4'], description: 'Attentive listen & perk ears' },
        { keys: ['Space'], description: 'Pet Scout when companion avatar is focused' }
      ]
    },
    {
      title: 'Accessibility & Forms',
      icon: ShieldCheck,
      items: [
        { keys: ['Tab'], description: 'Move forward to next interactive control' },
        { keys: ['Shift', 'Tab'], description: 'Move backward to previous interactive control' },
        { keys: ['Enter'], description: 'Activate buttons, links, or submit active form' },
        { keys: ['Space'], description: 'Toggle switches, checkboxes, or activate buttons' }
      ]
    }
  ];

  return (
    <AccessibleModal
      isOpen={isOpen}
      onClose={onClose}
      title="Keyboard Shortcuts & Accessibility Guide"
      maxWidth="680px"
    >
      <div style={{ display: 'grid', gap: '20px' }}>
        <p style={{ margin: '0 0 10px', fontSize: '13px', color: 'var(--muted, #a5a8c2)', lineHeight: 1.5 }}>
          CaughtYouSlacking is fully operable without a mouse. Shortcut keystrokes are strictly protected and never intercept your typing while typing inside input fields, textareas, or dropdown selectors.
        </p>

        {shortcutGroups.map(group => (
          <div key={group.title} style={{ background: 'rgba(255, 255, 255, 0.03)', borderRadius: '12px', padding: '16px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <group.icon size={16} style={{ color: 'var(--orange, #ffc23f)' }} />
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: 'var(--ink, #fff)' }}>
                {group.title}
              </h3>
            </div>

            <div style={{ display: 'grid', gap: '8px' }}>
              {group.items.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '16px',
                    padding: '6px 8px',
                    borderRadius: '6px',
                    fontSize: '12px'
                  }}
                >
                  <span style={{ color: 'var(--text-muted, #c5c8dc)' }}>{item.description}</span>
                  <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                    {item.keys.map((k, kIdx) => (
                      <kbd
                        key={kIdx}
                        style={{
                          background: 'rgba(255, 255, 255, 0.1)',
                          border: '1px solid rgba(255, 255, 255, 0.2)',
                          color: '#fff',
                          borderRadius: '4px',
                          padding: '2px 7px',
                          fontSize: '11px',
                          fontFamily: 'Consolas, monospace',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.3)'
                        }}
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
          <button className="button button-dark" onClick={onClose}>
            Got it (Escape)
          </button>
        </div>
      </div>
    </AccessibleModal>
  );
}
