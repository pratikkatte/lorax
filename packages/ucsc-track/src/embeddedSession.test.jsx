import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSession } from '../../core/src/hooks/useSession.jsx';

vi.mock('../../core/src/services/api.js', () => ({ initSession: vi.fn(async () => 'iframe-session') }));
afterEach(() => vi.unstubAllGlobals());

it('connects and clears its in-memory session when browser storage is denied', async () => {
  vi.stubGlobal('localStorage', {
    getItem() { throw new Error('Storage denied'); },
    setItem() { throw new Error('Storage denied'); },
    removeItem() { throw new Error('Storage denied'); },
  });
  const { result } = renderHook(() => useSession({ apiBase: 'https://api.lorax.in' }));
  await act(async () => { expect(await result.current.initializeSession()).toBe('iframe-session'); });
  expect(result.current.getSid()).toBe('iframe-session');
  act(() => result.current.clearSession());
  expect(result.current.getSid()).toBeNull();
});
