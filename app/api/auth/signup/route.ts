import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcryptjs";
import { z } from "zod";
import { authStore } from "@/lib/auth-store";

const signupSchema = z.object({
  email: z.string().email("Nieprawidłowy email"),
  password: z.string().min(8, "Hasło musi mieć co najmniej 8 znaków"),
  name: z.string().min(1, "Imię jest wymagane").max(100),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = signupSchema.safeParse(body);

    if (!parsed.success) {
      const error = parsed.error.issues[0];
      if (!error) {
        return NextResponse.json(
          { error: "Validation failed" },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: error.message },
        { status: 400 }
      );
    }

    const { email, password, name } = parsed.data;
    const store = authStore();

    const existing = await store.findUserByEmail(email);
    if (existing) {
      return NextResponse.json(
        { error: "Konto z tym emailem już istnieje" },
        { status: 409 }
      );
    }

    const passwordHash = await hash(password, 10);
    await store.createCredentialsUser(email, passwordHash, name);

    return NextResponse.json(
      { message: "Konto zostało utworzone" },
      { status: 201 }
    );
  } catch (error) {
    console.error("signup_failed", {
      type: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Błąd rejestracji" },
      { status: 500 }
    );
  }
}
