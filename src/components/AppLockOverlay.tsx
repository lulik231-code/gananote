import { useAppLock } from "@/contexts/AppLockContext";
import { LockScreen } from "@/components/LockScreen";

export const AppLockOverlay = () => {
  const { isLocked } = useAppLock();
  if (!isLocked) return null;
  return <LockScreen />;
};
