import React, { useEffect, useState } from 'react';

interface LazyModalSlotProps {
  when: boolean;
  children: React.ReactNode;
}

/**
 * Delays mounting a React.lazy modal until `when` first becomes true,
 * then keeps it mounted so exit animations (`useAnimatedPresence`) continue working smoothly.
 */
export const LazyModalSlot: React.FC<LazyModalSlotProps> = ({ when, children }) => {
  const [hasOpened, setHasOpened] = useState<boolean>(when);

  useEffect(() => {
    if (when && !hasOpened) {
      setHasOpened(true);
    }
  }, [when, hasOpened]);

  if (!hasOpened) return null;
  return <>{children}</>;
};
