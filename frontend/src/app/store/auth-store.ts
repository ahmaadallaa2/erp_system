import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AuthContext, AuthUser } from "../../features/auth/types";

type AuthState = {
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  hasHydrated: boolean;
  authContext: AuthContext | null;
  user: AuthUser | null;
  isContextLoading: boolean;
  setTokens: (access: string, refresh: string) => void;
  setAccessToken: (access: string) => void;
  setAuthContext: (context: AuthContext | null) => void;
  setContextLoading: (isLoading: boolean) => void;
  setHasHydrated: (hasHydrated: boolean) => void;
  logout: () => void;
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      hasHydrated: false,
      authContext: null,
      user: null,
      isContextLoading: false,

      setTokens: (access, refresh) => {
        if (!access || !refresh) {
          throw new Error("Login response is missing access or refresh token.");
        }

        set({
          accessToken: access,
          refreshToken: refresh,
          isAuthenticated: true,
          authContext: null,
          user: null,
        });
      },

      setAccessToken: (access) => {
        if (!access) {
          return;
        }

        set({
          accessToken: access,
          isAuthenticated: true,
        });
      },

      setAuthContext: (context) =>
        set({
          authContext: context,
          user: context?.user ?? null,
        }),

      setContextLoading: (isLoading) =>
        set({
          isContextLoading: isLoading,
        }),

      setHasHydrated: (hasHydrated) =>
        set({
          hasHydrated,
        }),

      logout: () =>
        set({
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
          authContext: null,
          user: null,
          isContextLoading: false,
        }),
    }),
    {
      name: "auth-storage",
      partialize: (state) => ({
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
      }),
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          useAuthStore.setState({ hasHydrated: true, isAuthenticated: false });
          return;
        }

        // Keep isAuthenticated aligned with the restored access token.
        if (state) {
          useAuthStore.setState({
            hasHydrated: true,
            isAuthenticated: Boolean(state.accessToken && state.refreshToken),
          });
          return;
        }

        useAuthStore.setState({ hasHydrated: true });
      },
    }
  )
);
