// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { WelcomeContent } from "@/app/welcome/welcome-content";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("FacePay public website redesign", () => {
  it("renders cohesive hero headline, working CTAs, disclaimer, and never requests camera access", () => {
    const getUserMediaSpy = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: getUserMediaSpy },
    });

    render(<WelcomeContent />);

    expect(
      screen.getByRole("heading", { name: /Your Face\.\s*Your Payment\./i }),
    ).toBeTruthy();
    expect(
      screen.getByText(/Experience a simpler way to pay with facial recognition and a digital wallet\./i),
    ).toBeTruthy();

    const exploreLinks = screen.getAllByRole("link", { name: /Explore FacePay/i });
    expect(exploreLinks[0].getAttribute("href")).toBe("/register");

    const howItWorksCta = screen.getByRole("link", { name: /See How It Works/i });
    expect(howItWorksCta.getAttribute("href")).toBe("#how-it-works");

    expect(getUserMediaSpy).not.toHaveBeenCalled();
  });

  it("provides sticky nav destinations, Sign In/Register links, and mobile menu toggle that closes on navigation", async () => {
    render(<WelcomeContent />);

    const nav = screen.getByRole("navigation", { name: "Primary Navigation" });
    for (const label of [
      "How It Works",
      "Face Enrollment",
      "Identification",
      "Security & Privacy",
      "Benefits",
      "FAQ",
    ]) {
      expect(within(nav).getByRole("link", { name: label })).toBeTruthy();
    }

    const signInLinks = screen.getAllByRole("link", { name: /Sign In/i });
    expect(signInLinks.some((a) => a.getAttribute("href") === "/login")).toBe(true);

    const getStarted = screen.getAllByRole("link", { name: /Get Started/i });
    expect(getStarted.some((a) => a.getAttribute("href") === "/register")).toBe(true);

    // Open mobile menu, click an anchor, verify mobile drawer closes
    const toggle = screen.getByRole("button", { name: /Open navigation menu/i });
    fireEvent.click(toggle);
    const mobileNav = screen.getByRole("navigation", { name: "Mobile Navigation" });
    fireEvent.click(within(mobileNav).getByRole("link", { name: "FAQ" }));
    await waitFor(() =>
      expect(screen.queryByRole("navigation", { name: "Mobile Navigation" })).toBeNull(),
    );
  });

  it("supports interactive 4-step How It Works stepper and auto-play toggle", () => {
    render(<WelcomeContent />);

    const tablist = screen.getByRole("tablist", { name: /How FacePay works steps/i });
    const step4Tab = within(tablist).getByRole("tab", { name: /Complete Payment/i });
    fireEvent.click(step4Tab);

    expect(screen.getByText(/Double-Entry Settlement & Receipt/i)).toBeTruthy();
    expect(screen.getByText(/RCP-DEMO-450/i)).toBeTruthy();

    const playBtn = screen.getByRole("button", { name: /Auto-Play Steps/i });
    fireEvent.click(playBtn);
    expect(screen.getByRole("button", { name: /Pause Walkthrough/i })).toBeTruthy();
  });

  it("updates illustrative Explore Matching threshold status cleanly on slider change", () => {
    render(<WelcomeContent />);

    const slider = screen.getByLabelText("Illustrative biometric similarity score slider") as HTMLInputElement;
    const status = screen.getByTestId("identification-sim-status");
    expect(status.textContent).toContain("MATCHED");

    fireEvent.change(slider, { target: { value: "0.22" } });
    expect(status.textContent).toContain("UNKNOWN_USER (FAILED CLOSED)");

    fireEvent.change(slider, { target: { value: "0.80" } });
    expect(status.textContent).toContain("MATCHED");
  });

  it("switches Product Showcase tabs across Customer, Merchant, and Admin previews", () => {
    render(<WelcomeContent />);

    const showcaseTabs = screen.getByRole("tablist", { name: /FacePay portal previews/i });
    expect(screen.getByText(/Customer Wallet & Digital Identity/i)).toBeTruthy();

    fireEvent.click(within(showcaseTabs).getByRole("tab", { name: "Merchant" }));
    expect(screen.getByText(/Store Owner POS Terminal & Reports/i)).toBeTruthy();

    fireEvent.click(within(showcaseTabs).getByRole("tab", { name: "Admin" }));
    expect(screen.getByText(/Platform Governance & Audit Console/i)).toBeTruthy();
  });

  it("runs Interactive Product Demonstration without calling backend APIs and shows simulated receipt", () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<WelcomeContent />);

    fireEvent.click(screen.getByRole("button", { name: /Start Demo/i }));
    expect(
      screen.getByRole("heading", { name: /1\. Store Initiates Checkout Request/i }),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    const receipt = screen.getByTestId("demo-checkout-receipt");
    expect(receipt.textContent).toContain("Payment Successful");
    expect(receipt.textContent).toContain("₹450.00");
    expect(receipt.textContent).toContain("Frontend Demonstration — No Real Money Debited");
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Replay Demo/i }));
    expect(
      screen.getByRole("heading", { name: /1\. Store Initiates Checkout Request/i }),
    ).toBeTruthy();
  });

  it("toggles FAQ accordion items accessibly and renders footer educational disclosure", () => {
    render(<WelcomeContent />);

    const q1 = screen.getByRole("button", { name: "What is FacePay?" });
    const q3 = screen.getByRole("button", { name: "Is FacePay using real money?" });
    expect(q1.getAttribute("aria-expanded")).toBe("true");
    expect(q3.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(q3);
    expect(q3.getAttribute("aria-expanded")).toBe("true");
    expect(q1.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText(/simulated wallet balances, test-mode gateway checkouts/i)).toBeTruthy();

    expect(document.body.textContent).toContain("FacePay — Face Recognition Based Payment System");
    expect(document.body.textContent).toContain("Educational Demonstration — No Real Money");
    const repoLink = screen.getByRole("link", { name: /GitHub Repository/i });
    expect(repoLink.getAttribute("href")).toBe(
      "https://github.com/Prajvalinjar/FacePay-Face-Recognition-Based-Payment-System",
    );
  });

  it("respects prefers-reduced-motion cleanly", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    render(<WelcomeContent />);
    expect(
      screen.getByRole("heading", { name: /Your Face\.\s*Your Payment\./i }),
    ).toBeTruthy();
  });

  it("wraps element resets in @layer base, scopes Plus Jakarta Sans, and preserves high-contrast CTAs", () => {
    const cssPath = resolve(process.cwd(), "src/app/globals.css");
    const globalsCss = readFileSync(cssPath, "utf8");

    expect(globalsCss).toContain("Plus+Jakarta+Sans");
    expect(globalsCss).toMatch(/\.welcome-page\s+h1[\s\S]*?font-family:\s*"Plus Jakarta Sans"/);
    expect(globalsCss).toMatch(/@layer base\s*\{[\s\S]*?a\s*\{[\s\S]*?color:\s*var\(--brand\)/);
    expect(globalsCss).toMatch(/@layer base\s*\{[\s\S]*?button\s*\{[\s\S]*?color:\s*inherit/);

    render(<WelcomeContent />);

    const heroSection = screen
      .getByRole("heading", { name: /Your Face\.\s*Your Payment\./i })
      .closest("section");
    expect(heroSection?.style.background).toMatch(/#F5F3FF|rgb\(245,\s*243,\s*255\)/i);

    const explorePrimary = screen.getAllByRole("link", { name: /Explore FacePay/i })[0];
    expect(explorePrimary.className).toContain("bg-[#6D28D9]");
    expect(explorePrimary.className).toContain("text-white");

    const getStarted = screen.getAllByRole("link", { name: /Get Started/i })[0];
    expect(getStarted.className).toContain("bg-[#6D28D9]");
    expect(getStarted.className).toContain("text-white");

    const signIn = screen.getAllByRole("link", { name: /Sign In/i })[0];
    expect(signIn.className).toContain("bg-white");
    expect(signIn.className).toContain("text-[#0F172A]");

    const seeHowItWorks = screen.getByRole("link", { name: /See How It Works/i });
    expect(seeHowItWorks.className).toContain("bg-white");
    expect(seeHowItWorks.className).toContain("text-[#0F172A]");

    const startDemo = screen.getByRole("button", { name: /Start Demo/i });
    expect(startDemo.className).toContain("bg-[#6D28D9]");
    expect(startDemo.className).toContain("text-white");
  });
});
