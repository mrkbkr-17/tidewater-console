import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// Pages load on first use (code splitting), and the chart library is large: under a full parallel run the
// first render can take over a second, so lookups wait up to 4 s.
import { configure } from "@testing-library/react";
configure({ asyncUtilTimeout: 4000 });

// A page that waits for AWS asks the server every few seconds: only lib/one-window.test.tsx looks at that.
import { questions } from "@/lib/one-window";
questions.on = false;
