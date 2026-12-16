import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { authStore } from "@/lib/auth-store";
import { authSettings } from "@/lib/server-config";
import {
  fetchGarminProfile,
  garminOAuth,
} from "@/backend/auth/garmin";

const tokenSchema = z.object({
  access_token: z.string().min(1).max(8192),
  refresh_token: z.string().min(1).max(8192),
  expires_in: z.number().int().positive(),
  token_type: z.string(),
});

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");

  if (!code || !state) {
    return NextResponse.redirect(
      new URL("/settings?error=integration-failed", request.url)
    );
  }

  const stateCookie = request.cookies.get("garmin_oauth_state")?.value;
  if (!stateCookie || stateCookie !== state) {
    return NextResponse.redirect(
      new URL("/settings?error=integration-failed", request.url)
    );
  }

  const settings = authSettings();
  if (!settings?.garmin) {
    return NextResponse.redirect(
      new URL("/settings?error=configuration", request.url)
    );
  }

  try {
    const auth = Buffer.from(
      `${settings.garmin.AUTH_GARMIN_ID}:${settings.garmin.AUTH_GARMIN_SECRET}`
    ).toString("base64");

    const tokenResponse = await fetch(garminOAuth.token, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${auth}`,
      },
      body: new URLSearchParams({
        code,
        grant_type: "authorization_code",
        redirect_uri: `${request.nextUrl.origin}/api/integrations/garmin/callback`,
      }),
    });

    if (!tokenResponse.ok) {
      return NextResponse.redirect(
        new URL("/settings?error=integration-failed", request.url)
      );
    }

    const tokenData = await tokenResponse.json();
    const tokens = tokenSchema.parse(tokenData);
    const expiresAt = Math.floor(Date.now() / 1000) + tokens.expires_in;

    const profile = await fetchGarminProfile(tokens.access_token);

    const store = authStore();
    await store.saveConnection(session.user.id, {
      provider: "garmin",
      athleteId: profile.userId,
      name: "Użytkownik Garmin",
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt,
      scopes: profile.permissions,
    });

    const response = NextResponse.redirect(
      new URL("/settings?integration=garmin-connected", request.url)
    );
    response.cookies.delete("garmin_oauth_state");
    return response;
  } catch (error) {
    console.error("garmin_integration_callback_failed", {
      type: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.redirect(
      new URL("/settings?error=integration-failed", request.url)
    );
  }
}
