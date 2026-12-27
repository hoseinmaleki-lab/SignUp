import { createContext, useContext } from 'react';
import type { AdminAction, Dashboard } from '../../supabase/functions/_shared/admin-contract.ts';

export interface Question {
  title: string;
  description: string;
  actionLabel: string;
}

export interface Admin {
  dashboard: Dashboard;
  busy: boolean;
  /** Changes something. Resolves to the new state, or to null after showing the problem. */
  act: (action: AdminAction, args: object, done: string) => Promise<Dashboard | null>;
  /** Fetches or does something whose answer is not the dashboard. */
  query: <T>(action: AdminAction, args?: object, done?: string) => Promise<T | null>;
  /** Asks before something that cannot be undone. */
  ask: (question: Question) => Promise<boolean>;
}

export const AdminContext = createContext<Admin | null>(null);

export function useAdmin(): Admin {
  return useContext(AdminContext)!;
}
