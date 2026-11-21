import { NextResponse } from "next/server";

/** Recipient bindings cannot be reset. */
export function POST() {
  return NextResponse.json({ error: "not-found" }, { status: 404 });
}
