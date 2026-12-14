"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Permission } from "@/types/rbac";
import { appRoleCan, APP_ROLES, type AppRole } from "./roles";
import type { AuthSession } from "./session";

export interface AuthContextValue {
  session: AuthSession;
  role: AppRole;
  roleLabel: string;
  /** Role-based permission check. */
  can: (permission: Permission) => boolean;
}

function buildValue(session: AuthSession): AuthContextValue {
  return {
    session,
    role: session.user.role,
    roleLabel: APP_ROLES[session.user.role].label,
    can: (permission) => appRoleCan(session.user.role, permission),
  };
}

// Provided by the signed-in app layout; null outside it.
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  session,
}: {
  children: ReactNode;
  session: AuthSession;
}) {
  return (
    <AuthContext.Provider value={buildValue(session)}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
