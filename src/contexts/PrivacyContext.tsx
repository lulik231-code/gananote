import React, { createContext, useContext, useState, useCallback } from "react";

interface PrivacyContextType {
  privacyMode: boolean;
  togglePrivacyMode: () => void;
  maskName: (firstName: string, lastName?: string | null) => string;
}

const PrivacyContext = createContext<PrivacyContextType>({
  privacyMode: false,
  togglePrivacyMode: () => {},
  maskName: (first, last) => `${first} ${last || ""}`.trim(),
});

export const usePrivacy = () => useContext(PrivacyContext);

export const PrivacyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [privacyMode, setPrivacyMode] = useState(false);

  const togglePrivacyMode = useCallback(() => {
    setPrivacyMode((prev) => !prev);
  }, []);

  const maskName = useCallback(
    (firstName: string, lastName?: string | null) => {
      if (!privacyMode) return `${firstName} ${lastName || ""}`.trim();
      const maskedLast = lastName ? `${lastName.charAt(0)}.` : "";
      return `${firstName} ${maskedLast}`.trim();
    },
    [privacyMode]
  );

  return (
    <PrivacyContext.Provider value={{ privacyMode, togglePrivacyMode, maskName }}>
      {children}
    </PrivacyContext.Provider>
  );
};
