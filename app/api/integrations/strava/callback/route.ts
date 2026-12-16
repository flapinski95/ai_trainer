import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { authStore } from "@/lib/auth-store";
import { authSettings } from "@/lib/server-config";
import { historyStore } from "@/lib/history-store";
import { requestStravaBackfill } from "@/backend/strava/backfill";

const tokenSchema = z.object({
  token_type: z.literal("Bearer"),
  expires_in: z.number().int().positive(),
  expires_at: z.number().int().positive(),
  access_token: z.string().min(1).max(1024),
  refresh_token: z.string().min(1).max(1024),
});

const athleteSchema = z.object({
  id: z.number().int().positive(),
  firstname: z.string().max(100),
  lastname: z.string().max(100),
});

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const scope = request.nextUrl.searchParams.get("scope");

  if (!code || !state) {
    return NextResponse.redirect(
      new URL("/settings?error=integration-failed", request.url)
    );
  }

  const stateCookie = request.cookies.get("strava_oauth_state")?.value;
  if (!stateCookie || stateCookie !== state) {
    return NextResponse.redirect(
      new URL("/settings?error=integration-failed", request.url)
    );
  }

  const settings = authSettings();
  if (!settings?.strava) {
    return NextResponse.redirect(
      new URL("/settings?error=configuration", request.url)
    );
  }

  try {
    const tokenResponse = await fetch("https://www.strava.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: settings.strava.AUTH_STRAVA_ID,
        client_secret: settings.strava.AUTH_STRAVA_SECRET,
        code,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenResponse.ok) {
      return NextResponse.redirect(
        new URL("/settings?error=integration-failed", request.url)
      );
    }

    const tokenData = await tokenResponse.json();
    const tokens = tokenSchema.parse(tokenData);
    const athlete = athleteSchema.parse(tokenData.athlete);

    const store = authStore();
    await store.saveConnection(session.user.id, {
      provider: "strava",
      athleteId: String(athlete.id),
      name: `${athlete.firstname} ${athlete.lastname}`,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: tokens.expires_at,
      scopes: (scope || "").split(",").filter(Boolean),
    });

    try {
      await requestStravaBackfill(
        historyStore(),
        session.user.id,
        (scope || "").includes("activity:read_all"),
      );
    } catch (err) {
      console.error("strava_backfill_enqueue_failed", {
        type: err instanceof Error ? err.name : "UnknownError",
      });
    }

    const response = NextResponse.redirect(
      new URL("/settings?integration=strava-connected", request.url)
    );
    response.cookies.delete("strava_oauth_state");
    return response;
  } catch (error) {
    console.error("strava_integration_callback_failed", {
      type: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.redirect(
      new URL("/settings?error=integration-failed", request.url)
    );
  }
}
