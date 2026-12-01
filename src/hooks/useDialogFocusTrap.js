import { useEffect, useRef } from 'react';

// Focus trap for modal dialogs: focuses the dialog on mount, cycles Tab/Shift+Tab
// within it, handles Escape when onEscape is provided, and restores focus to the
// previously focused element on unmount.
export function useDialogFocusTrap(dialogRef, enabled = true, onEscape) {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    const el = dialogRef.current;
    if (!enabled || !el) return;
    const previouslyFocused = document.activeElement;
    el.focus();
    const handleKeyDown = (e) => {
      // Yield to any open native top-layer <dialog> (e.g. ConfirmDialog).
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape' && onEscapeRef.current) {
        e.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = [...el.querySelectorAll('button, [href], input, select, textarea, [tabindex]')]
        .filter(node => node.tabIndex >= 0 && !node.matches(':disabled')
          && !node.closest('[inert]') && node.getClientRects().length > 0
          && getComputedStyle(node).visibility !== 'hidden');
      if (focusable.length === 0) {
        e.preventDefault();
        el.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === el || !el.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || active === el || !el.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [dialogRef, enabled]);
}
