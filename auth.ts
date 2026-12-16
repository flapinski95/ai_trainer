import "server-only";
import NextAuth, { AuthError } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { hash, compare } from "bcryptjs";
import { z } from "zod";
import { authStore } from "@/lib/auth-store";
import { authSettings } from "@/lib/server-config";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut } = NextAuth((request) => {
  const settings = authSettings();
  return {
    secret: settings?.AUTH_SECRET,
    trustHost: Boolean(settings),
    session: { strategy: "jwt", maxAge: 60 * 60 * 8 },
    pages: { signIn: "/login", error: "/login" },
    providers: [
      Google({
        clientId: settings?.google?.GOOGLE_CLIENT_ID || "",
        clientSecret: settings?.google?.GOOGLE_CLIENT_SECRET || "",
        allowDangerousEmailAccountLinking: true,
      }),
      Credentials({
        credentials: {
          email: { label: "Email", type: "email" },
          password: { label: "Hasło", type: "password" },
        },
        async authorize(credentials) {
          const parsed = credentialsSchema.safeParse(credentials);
          if (!parsed.success) return null;
          
          const { email, password } = parsed.data;
          const store = authStore();
          
          try {
            const user = await store.findUserByEmail(email);
            if (!user || !user.passwordHash) return null;
            
            const passwordMatch = await compare(password, user.passwordHash);
            if (!passwordMatch) return null;
            
            return {
              id: user.userId,
              email: user.email,
              name: user.name || "Zawodnik",
            };
          } catch (error) {
            console.error("credentials_auth_failed", {
              type: error instanceof Error ? error.name : "UnknownError",
            });
            return null;
          }
        },
      }),
    ],
    logger: {
      error(error) {
        console.error("authentication_failed", {
          type: error instanceof AuthError ? error.type : error.name,
          cause:
            error instanceof AuthError ? error.cause?.err?.name : undefined,
        });
      },
    },
    callbacks: {
      async jwt({ token, account, profile, user }) {
        if (account?.provider === "google" && profile) {
          const store = authStore();
          const userId = await store.resolveOrCreateUser({
            provider: "google",
            providerAccountId: String(profile.sub || ""),
            email: profile.email || "",
            name: profile.name || "Zawodnik",
          });
          return { sub: userId, name: profile.name || "Zawodnik" };
        }
        
        if (user?.id) {
          return { sub: user.id, name: user.name || "Zawodnik" };
        }
        
        return { sub: token.sub, name: token.name };
      },
      session({ session, token }) {
        session.user.id = token.sub ?? "";
        session.user.name = token.name ?? "Zawodnik";
        return session;
      },
    },
  };
});
