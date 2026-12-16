import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { auth } from "@/auth";
import { authSettings } from "@/lib/server-config";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = authSettings();
  if (!settings?.strava) {
    return NextResponse.json(
      { error: "Strava integration unavailable" },
      { status: 503 }
    );
  }

  const state = randomBytes(32).toString("hex");
  const params = new URLSearchParams({
    client_id: settings.strava.AUTH_STRAVA_ID,
    response_type: "code",
    redirect_uri: `${request.nextUrl.origin}/api/integrations/strava/callback`,
    scope: "read,activity:read_all",
    state,
    approval_prompt: "force",
  });

  const response = NextResponse.redirect(
    `https://www.strava.com/oauth/authorize?${params}`
  );
  response.cookies.set("strava_oauth_state", state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    maxAge: 600,
  });

  return response;
}
