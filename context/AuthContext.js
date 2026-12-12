import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  reloadAuthUser,
  sendEmailVerification,
  sendPasswordResetEmail,
  signUpUser,
  subscribeAuth,
} from '../utils/authService';
import { getAuthStatus } from '../utils/authService';

const AuthContext = createContext({
  user: null,
  isLoggedIn: false,
  authLoaded: false,
  authBusy: false,
  authStatus: null,
  refreshAuth: async () => {},
  login: async () => ({ ok: false }),
  signup: async () => ({ ok: false }),
  logout: async () => {},
  requestPasswordReset: async () => ({ ok: false }),
  requestEmailVerification: async () => ({ ok: false }),
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authStatus, setAuthStatus] = useState(() => getAuthStatus());

  const refreshAuth = useCallback(async () => {
    const profile = await getCurrentUser();
    setUser(profile);
    setAuthStatus(getAuthStatus());
    setAuthLoaded(true);
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    const unsub = subscribeAuth((nextUser) => {
      // Allow null so Firebase sign-out clears session state.
      setUser(nextUser);
      setAuthStatus(getAuthStatus());
      setAuthLoaded(true);
    });
    return unsub;
  }, []);

  const login = useCallback(async ({ email, password }) => {
    setAuthBusy(true);
    try {
      const result = await loginUser({ email, password });
      if (result.ok) {
        setUser(result.user);
      }
      setAuthStatus(getAuthStatus());
      return result;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signup = useCallback(async ({ name, email, password }) => {
    setAuthBusy(true);
    try {
      const result = await signUpUser({ name, email, password });
      if (result.ok) {
        setUser(result.user);
      }
      setAuthStatus(getAuthStatus());
      return result;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthBusy(true);
    try {
      await logoutUser();
      setUser(null);
      setAuthStatus(getAuthStatus());
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const requestPasswordReset = useCallback(async (email) => {
    setAuthBusy(true);
    try {
      return await sendPasswordResetEmail(email);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const requestEmailVerification = useCallback(async () => {
    setAuthBusy(true);
    try {
      const result = await sendEmailVerification();
      if (result.ok) {
        const reloaded = await reloadAuthUser();
        if (reloaded.user) setUser(reloaded.user);
      }
      return result;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoggedIn: Boolean(user),
        authLoaded,
        authBusy,
        authStatus,
        refreshAuth,
        login,
        signup,
        logout,
        requestPasswordReset,
        requestEmailVerification,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
