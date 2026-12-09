import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User } from '../types';
import {
  API_BASE,
  parseJsonSafe,
  getStoredAccessToken,
  getStoredRefreshToken,
  storeSessionTokens,
  clearStoredSessionTokens,
  refreshAccessToken,
} from '../services/api';

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (token: string, user: User, refreshToken?: string | null) => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(getStoredAccessToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const verifySession = useCallback(async () => {
    let activeToken = getStoredAccessToken();
    if (!activeToken) {
      // Check if an HttpOnly or stored refresh token can restore session
      activeToken = await refreshAccessToken();
      if (!activeToken) {
        setIsLoading(false);
        return;
      }
      setToken(activeToken);
    }

    try {
      let res = await fetch(`${API_BASE}/api/auth/me`, {
        credentials: 'include',
        headers: { Authorization: `Bearer ${activeToken}` },
      });

      if (res.status === 401) {
        const rotated = await refreshAccessToken();
        if (rotated) {
          setToken(rotated);
          res = await fetch(`${API_BASE}/api/auth/me`, {
            credentials: 'include',
            headers: { Authorization: `Bearer ${rotated}` },
          });
        }
      }

      if (res.ok) {
        const data = await parseJsonSafe(res);
        setUser(data.user);
      } else {
        clearStoredSessionTokens();
        setToken(null);
        setUser(null);
      }
    } catch (err) {
      console.error('Session verification error:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    verifySession();
  }, [verifySession]);

  const login = (newToken: string, newUser: User, refreshToken?: string | null) => {
    storeSessionTokens(newToken, refreshToken);
    setToken(newToken);
    setUser(newUser);
  };

  const logout = async () => {
    const currentAccess = getStoredAccessToken();
    const currentRefresh = getStoredRefreshToken();
    try {
      if (currentAccess) {
        await fetch(`${API_BASE}/api/auth/logout`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${currentAccess}`,
          },
          body: JSON.stringify(currentRefresh ? { refreshToken: currentRefresh } : {}),
        });
      }
    } catch {
      // Proceed with local cleanup even if network fails
    } finally {
      clearStoredSessionTokens();
      setToken(null);
      setUser(null);
    }
  };

  const hasPermission = useCallback(
    (permission: string) => {
      if (!user) return false;
      return Array.isArray(user.permissions) && user.permissions.includes(permission);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        login,
        logout,
        refreshUser: verifySession,
        hasPermission,
        isAuthenticated: !!user && !!token,
        isLoading,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
