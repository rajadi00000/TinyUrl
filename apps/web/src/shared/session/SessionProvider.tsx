import type { SessionDto, UserDto } from '@app/contracts';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiRequest } from '../api/client';

interface SessionContextValue {
  status: 'loading' | 'ready';
  user: UserDto | null;
  setUser(user: UserDto | null): void;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Who is signed in, shared by every feature. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: 'loading' | 'ready'; user: UserDto | null }>({
    status: 'loading',
    user: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<SessionDto>('/auth/session', { signal: controller.signal })
      .then(({ user }) => setState({ status: 'ready', user }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'ready', user: null });
      });
    return () => controller.abort();
  }, []);

  const setUser = useCallback((user: UserDto | null) => setState({ status: 'ready', user }), []);
  const signOut = useCallback(async () => {
    await apiRequest('/auth/sign-out', { method: 'POST' });
    setState({ status: 'ready', user: null });
  }, []);

  const value = useMemo(() => ({ ...state, setUser, signOut }), [state, setUser, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
