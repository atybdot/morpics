"use client";

// Dev-only loader for react-grab: hover any UI element and press Cmd/Ctrl+C
// to copy its source context for your agent. The NODE_ENV check is inlined
// at build time, so this is dead-code-eliminated from production bundles.
if (process.env.NODE_ENV === "development") {
  void import("react-grab");
}

export function ReactGrab() {
  return null;
}
