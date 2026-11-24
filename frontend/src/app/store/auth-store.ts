import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AuthContext, AuthUser, UserRole } from "../../features/auth/types";

/**
 * "live"   — signed in against the Wethaq API with JWT tokens.
 * "sample" — an explicitly labeled demo workspace that lives in this browser.
 *            The backend has no public sign-up endpoint (accounts are issued
 *            by a company admin), so signup opens a demo — never a silent fallback.
 */
export type SessionMode = "live" | "sample";

export type SampleProfile = {
  fullName: string;
  email: string;
  companyName: string;
  branchName?: string;
  jobTitle?: string;
  userType?: UserRole;
};

type AuthState = {
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  hasHydrated: boolean;
  mode: SessionMode | null;
  authContext: AuthContext | null;
  user: AuthUser | null;
  isContextLoading: boolean;
  setTokens: (access: string, refresh: string) => void;
  setAccessToken: (access: string) => void;
  startSampleSession: (profile: SampleProfile) => void;
  setAuthContext: (context: AuthContext | null) => void;
  setContextLoading: (isLoading: boolean) => void;
  setHasHydrated: (hasHydrated: boolean) => void;
  logout: () => void;
};

function buildSampleContext(profile: SampleProfile): AuthContext {
  return {
    user: {
      id: "sample-user",
      email: profile.email,
      full_name: profile.fullName,
      job_title: profile.jobTitle ?? "مدير الشركة",
      user_type: profile.userType ?? "company_admin",
      company_id: "sample-company",
      branch_id: "sample-branch",
    },
    company: { id: "sample-company", name: profile.companyName },
    branch: { id: "sample-branch", name: profile.branchName ?? "المقر الرئيسي" },
  };
}

const signedOut = {
  accessToken: null,
  refreshToken: null,
  isAuthenticated: false,
  hasHydrated: true,
  mode: null,
  authContext: null,
  user: null,
  isContextLoading: false,
} as const;

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      ...signedOut,
      hasHydrated: false,

      setTokens: (access, refresh) => {
        if (!access || !refresh) {
          throw new Error("Login response is missing access or refresh token.");
        }

        set({
          accessToken: access,
          refreshToken: refresh,
          isAuthenticated: true,
          mode: "live",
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

      startSampleSession: (profile) => {
        const context = buildSampleContext(profile);
        set({
          accessToken: null,
          refreshToken: null,
          isAuthenticated: true,
          mode: "sample",
          authContext: context,
          user: context.user,
          isContextLoading: false,
        });
      },

      setAuthContext: (context) =>
        set({
          authContext: context,
          user: context?.user ?? null,
        }),

      setContextLoading: (isLoading) => set({ isContextLoading: isLoading }),

      setHasHydrated: (hasHydrated) => set({ hasHydrated }),

      logout: () => set({ ...signedOut, hasHydrated: true }),
    }),
    {
      name: "wethaq-session",
      partialize: (state) => ({
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
        mode: state.mode,
        authContext: state.authContext,
        user: state.user,
      }),
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          useAuthStore.setState({ hasHydrated: true, isAuthenticated: false });
          return;
        }

        if (state) {
          const isAuthed =
            state.mode === "sample"
              ? Boolean(state.user)
              : Boolean(state.accessToken && state.refreshToken);
          useAuthStore.setState({
            hasHydrated: true,
            isAuthenticated: isAuthed,
          });
          return;
        }

        useAuthStore.setState({ hasHydrated: true });
      },
    }
  )
);
