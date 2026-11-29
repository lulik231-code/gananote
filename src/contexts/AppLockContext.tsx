import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";

interface AppLockContextType {
  isLocked: boolean;
  pinSet: boolean;
  setPin: (pin: string) => void;
  unlock: (pin: string) => boolean;
  lock: () => void;
  clearPin: () => void;
}

const AppLockContext = createContext<AppLockContextType>({
  isLocked: false,
  pinSet: false,
  setPin: () => {},
  unlock: () => false,
  lock: () => {},
  clearPin: () => {},
});

export const useAppLock = () => useContext(AppLockContext);

const IDLE_TIMEOUT = 5 * 60 * 1000; // 5 minutes
const PIN_STORAGE_KEY = "gan-hacham-pin";

export const AppLockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [storedPin, setStoredPin] = useState<string | null>(() => localStorage.getItem(PIN_STORAGE_KEY));
  const [isLocked, setIsLocked] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetIdleTimer = useCallback(() => {
    if (!storedPin) return;
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      setIsLocked(true);
    }, IDLE_TIMEOUT);
  }, [storedPin]);

  useEffect(() => {
    if (!storedPin) return;

    const events = ["mousedown", "keydown", "touchstart", "scroll"];
    const handler = () => resetIdleTimer();

    events.forEach((e) => window.addEventListener(e, handler, { passive: true }));
    resetIdleTimer();

    return () => {
      events.forEach((e) => window.removeEventListener(e, handler));
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [storedPin, resetIdleTimer]);

  const setPin = useCallback((pin: string) => {
    localStorage.setItem(PIN_STORAGE_KEY, pin);
    setStoredPin(pin);
    setIsLocked(false);
    resetIdleTimer();
  }, [resetIdleTimer]);

  const unlock = useCallback((pin: string) => {
    if (pin === storedPin) {
      setIsLocked(false);
      resetIdleTimer();
      return true;
    }
    return false;
  }, [storedPin, resetIdleTimer]);

  const lock = useCallback(() => {
    if (storedPin) setIsLocked(true);
  }, [storedPin]);

  const clearPin = useCallback(() => {
    localStorage.removeItem(PIN_STORAGE_KEY);
    setStoredPin(null);
    setIsLocked(false);
    if (idleTimer.current) clearTimeout(idleTimer.current);
  }, []);

  return (
    <AppLockContext.Provider value={{ isLocked, pinSet: !!storedPin, setPin, unlock, lock, clearPin }}>
      {children}
    </AppLockContext.Provider>
  );
};
