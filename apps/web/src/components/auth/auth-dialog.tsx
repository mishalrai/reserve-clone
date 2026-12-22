'use client';

import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { AUTH_TITLES, AuthForms, type AuthMode } from './auth-forms';

export function AuthDialog({ open, mode, onClose, onDone }: { open: boolean; mode: AuthMode; onClose: () => void; onDone: () => void }) {
  const [current, setCurrent] = useState<AuthMode>(mode);
  const [seen, setSeen] = useState({ open, mode });
  // Start from the requested screen each time the dialog is opened.
  if (seen.open !== open || seen.mode !== mode) {
    setSeen({ open, mode });
    if (open) setCurrent(mode);
  }
  return (
    <Dialog open={open} onClose={onClose} title={AUTH_TITLES[current]} size="sm" testId="auth-dialog">
      {open && <AuthForms key={mode} initialMode={mode} onModeChange={setCurrent} onDone={onDone} onNavigate={onClose} />}
    </Dialog>
  );
}
