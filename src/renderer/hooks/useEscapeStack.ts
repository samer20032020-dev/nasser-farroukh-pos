import { useEffect, useRef } from 'react';

const escapeStack: Array<{ id: string; onClose: () => void }> = [];
let listenerAttached = false;

function handleGlobalKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return;
  if (escapeStack.length === 0) return;
  e.preventDefault();
  e.stopPropagation();
  const top = escapeStack[escapeStack.length - 1];
  top.onClose();
}

function ensureListener(): void {
  if (!listenerAttached) {
    window.addEventListener('keydown', handleGlobalKeyDown, true);
    listenerAttached = true;
  }
}

/**
 * Registers an open modal/drawer in the unified ESC stack so pressing Escape
 * always closes only the topmost open layer.
 */
export function useEscapeStack(id: string, isOpen: boolean, onClose: () => void): void {
  const callbackRef = useRef(onClose);
  callbackRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    ensureListener();

    const entry = {
      id,
      onClose: () => callbackRef.current(),
    };
    escapeStack.push(entry);

    return () => {
      const idx = escapeStack.findIndex((item) => item === entry);
      if (idx !== -1) {
        escapeStack.splice(idx, 1);
      }
    };
  }, [id, isOpen]);
}
