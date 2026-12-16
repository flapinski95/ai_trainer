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
  if (!settings?.garmin) {
    return NextResponse.json(
      { error: "Garmin integration unavailable" },
      { status: 503 }
    );
  }

  const state = randomBytes(32).toString("hex");
  const params = new URLSearchParams({
    client_id: settings.garmin.AUTH_GARMIN_ID,
    response_type: "code",
    redirect_uri: `${request.nextUrl.origin}/api/integrations/garmin/callback`,
    state,
  });

  const response = NextResponse.redirect(
    `https://connect.garmin.com/oauth2Confirm?${params}`
  );
  response.cookies.set("garmin_oauth_state", state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    maxAge: 600,
  });

  return response;
}
