import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { API_BASE_URL } from '../config';

const AuthContext = createContext();
const STORAGE_KEY = 'scamshield_user';

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [loginLogs, setLoginLogs] = useState([]);
  const [authNotification, setAuthNotification] = useState(null);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [currentUser]);

  const setUserAndNotify = (user, message, duration = 5000) => {
    setCurrentUser(user);
    setAuthNotification(message);
    setTimeout(() => setAuthNotification(null), duration);
  };

  const fetchLoginLogs = useCallback(async (email) => {
    const targetEmail = email || currentUser?.email;
    if (!targetEmail) return [];
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/auth/login-logs?email=${encodeURIComponent(targetEmail)}&limit=15`
      );
      if (!res.ok) return [];
      const data = await res.json();
      const logs = Array.isArray(data.logs) ? data.logs : [];
      setLoginLogs(logs);
      return logs;
    } catch {
      return [];
    }
  }, [currentUser?.email]);

  const login = async ({ email, password }) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Invalid email or password.');
    }

    setLoginLogs(Array.isArray(data.loginLogs) ? data.loginLogs : []);
    setUserAndNotify(data.user, `Welcome back, ${data.user.name}!`);
    return data.user;
  };

  const signup = async ({ name, email, password }) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Could not create account.');
    }

    setLoginLogs(Array.isArray(data.loginLogs) ? data.loginLogs : []);
    setUserAndNotify(data.user, `Account created! Welcome to ScamShieldAI, ${data.user.name}.`);
    return data.user;
  };

  const logout = () => {
    setCurrentUser(null);
    setLoginLogs([]);
    setAuthNotification('You have logged out successfully.');
    setTimeout(() => setAuthNotification(null), 4000);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        loginLogs,
        fetchLoginLogs,
        login,
        signup,
        logout,
        authNotification,
        clearNotification: () => setAuthNotification(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
