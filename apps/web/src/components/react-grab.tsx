"use client";

// Dev-only loader for react-grab: hover any UI element and press Cmd/Ctrl+C
// to copy its source context for your agent. The NODE_ENV check is inlined
// at build time, so this is dead-code-eliminated from production bundles.
//
// Off by default. react-grab 0.2.0 reaches into React fiber internals and
// throws "Cannot read properties of null (reading 'state')" on React 19.3.0
// from its fiber hooks (setPointer, clearGrabbedBoxes, incrementViewportVersion).
// It spams the console on every dev reload and never finishes installing, so
// it has no value until upstream ships a fix.
//
// Re-enable with NEXT_PUBLIC_REACT_GRAB=1 once react-grab is updated.
if (
  process.env.NODE_ENV === "development" &&
  process.env.NEXT_PUBLIC_REACT_GRAB
) {
  void import("react-grab");
}

export function ReactGrab() {
  return null;
}
