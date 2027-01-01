// @vitest-environment jsdom
// The About modal shows the single developer attribution, identical across the
// showcase apps: "Erling Wulf Weinreich (0xWulf)" and a mailto link to
// dev@0xwulf.dev.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// getPersistenceState hits IndexedDB; stub it so the modal can render in jsdom.
vi.mock("@/lib/backup", () => ({
  getPersistenceState: () => Promise.resolve(true),
}));

import { AboutModal } from "./AboutModal";

afterEach(() => cleanup());

// The version shown in the modal must always match the shipped release.
import { readFileSync } from "node:fs";
import { join } from "node:path";
const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as {
  version: string;
};

describe("AboutModal developer attribution", () => {
  it("shows the shipped version from package.json", () => {
    render(<AboutModal open onClose={() => {}} />);
    expect(screen.getByText(`v${pkg.version}`)).toBeTruthy();
  });

  it("titles the release notes with the shipped major.minor", () => {
    render(<AboutModal open onClose={() => {}} />);
    const [major, minor] = pkg.version.split(".");
    expect(screen.getByRole("heading", { name: `What's new in ${major}.${minor}` })).toBeTruthy();
  });

  it("names the developer and links the contact email", () => {
    render(<AboutModal open onClose={() => {}} />);

    expect(
      screen.getByText(/Erling Wulf Weinreich \(0xWulf\)/),
    ).toBeTruthy();

    const mail = screen.getByRole("link", { name: "dev@0xwulf.dev" });
    expect(mail.getAttribute("href")).toBe("mailto:dev@0xwulf.dev");
  });
});
