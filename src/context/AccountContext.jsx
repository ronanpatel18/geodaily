import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { account } from '../lib/account';
import { AppProvider } from './AppContext';

const AccountContext = createContext(null);
export const useAccount = () => useContext(AccountContext);

export function AccountProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const channel = useRef(null);
  const generation = useRef(0);
  useEffect(() => {
    const refresh = async () => {
      const current = ++generation.current;
      try {
        const data = await account('session');
        if (current === generation.current) {
          setUser(data.user);
          setUnavailable(false);
        }
      } catch {
        if (current === generation.current) setUnavailable(true);
      } finally {
        if (current === generation.current) setReady(true);
      }
    };
    refresh();
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('geodaily-account');
      channel.current.onmessage = refresh;
    }
    window.addEventListener('geodaily-session-changed', refresh);
    return () => {
      generation.current++;
      channel.current?.close();
      window.removeEventListener('geodaily-session-changed', refresh);
    };
  }, []);
  function changeUser(next) {
    generation.current++;
    setUser(next);
    setUnavailable(false);
    channel.current?.postMessage('change');
  }
  return (
    <AccountContext.Provider value={{ user, changeUser, unavailable }}>
      {ready ? (
        <AppProvider key={user?.id || 'guest'} owner={user?.id}>
          {children}
        </AppProvider>
      ) : (
        <main className="screen screen--center" role="status">
          Loading GeoDaily…
        </main>
      )}
    </AccountContext.Provider>
  );
}
