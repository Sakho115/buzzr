import { create } from 'zustand';
import { getBackend } from '../lib/backend';
import type { AdminUser } from '../types/buzzr';

interface AuthState {
  adminUser: AdminUser | null;
  initialized: boolean;
  loading: boolean;
  initAuth: () => Promise<void>;
  signIn: (password: string) => Promise<AdminUser>;
  signOut: () => Promise<void>;
}

let authUnsub: (() => void) | null = null;

export const useAuthStore = create<AuthState>((set) => ({
  adminUser: null,
  initialized: false,
  loading: true,

  initAuth: async () => {
    set({ loading: true });
    try {
      const backend = await getBackend();
      const user = await backend.getAdminUser();
      if (authUnsub) authUnsub();
      authUnsub = backend.onAdminAuthChange((nextUser) => {
        set({ adminUser: nextUser, initialized: true, loading: false });
      });
      set({ adminUser: user, initialized: true, loading: false });
    } catch {
      set({ adminUser: null, initialized: true, loading: false });
    }
  },

  signIn: async (password) => {
    const backend = await getBackend();
    const user = await backend.signInAdmin(password);
    set({ adminUser: user, initialized: true, loading: false });
    return user;
  },

  signOut: async () => {
    const backend = await getBackend();
    await backend.signOutAdmin();
    set({ adminUser: null, initialized: true, loading: false });
  },
}));
