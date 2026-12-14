import type { AppRole } from "./roles";

export interface AuthTenant {
  id: string;
  name: string;
  slug: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: AppRole;
}

export interface AuthSession {
  tenant: AuthTenant;
  user: AuthUser;
}
