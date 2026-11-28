import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LearningPassCheckoutButton } from "./learning-pass";
import { Navbar } from "./navbar";

const mocks = vi.hoisted(() => ({
  useAuth: vi.fn(),
  useCreatorAccess: vi.fn(),
  useLearningPassAccess: vi.fn(),
  useProgress: vi.fn(),
  useStartLearningPassCheckout: vi.fn(),
}));

vi.mock("@clerk/react", () => ({
  useAuth: mocks.useAuth,
}));

vi.mock("@workspace/api-client-react", () => ({
  useStartLearningPassCheckout: mocks.useStartLearningPassCheckout,
  useGetFeatureFlags: () => ({ data: { payments: true, discord: true, email: true } }),
}));

vi.mock("@/hooks/use-learning-pass-access", () => ({
  useLearningPassAccess: mocks.useLearningPassAccess,
}));

vi.mock("@/hooks/use-creator-access", () => ({
  useCreatorAccess: mocks.useCreatorAccess,
}));

vi.mock("@/hooks/use-progress", () => ({
  useProgress: mocks.useProgress,
}));

describe("Learning Pass entitlement UI", () => {
  beforeEach(() => {
    mocks.useAuth.mockReturnValue({ isLoaded: true, userId: "user-with-pass" });
    mocks.useLearningPassAccess.mockReturnValue({
      hasAccess: true,
      isCheckingAccess: false,
      isAccessResolved: true,
    });
    mocks.useCreatorAccess.mockReturnValue({
      isCreator: true,
      isCheckingCreatorAccess: false,
      isCreatorAccessResolved: true,
    });
    mocks.useProgress.mockReturnValue({
      user: { firstName: "Ana" },
      isAuthenticated: true,
      isAuthLoading: false,
      syncStatus: "synced",
      logout: vi.fn(),
    });
    mocks.useStartLearningPassCheckout.mockReturnValue({
      isPending: false,
      mutate: vi.fn(),
    });
  });

  it("tidak merender tombol checkout untuk pemilik Learning Pass", () => {
    render(<LearningPassCheckoutButton />);

    expect(
      screen.queryByRole("button", { name: /beli learning pass/i }),
    ).not.toBeInTheDocument();
  });

  it("tidak merender link Learning Pass di navigasi pemilik pass", () => {
    render(<Navbar />);

    expect(
      screen.queryByRole("link", { name: "Learning Pass" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Profil" })).toHaveAttribute(
      "href",
      "/profile",
    );
  });

  it("tidak merender tab Kreator untuk pengguna biasa", () => {
    mocks.useCreatorAccess.mockReturnValue({
      isCreator: false,
      isCheckingCreatorAccess: false,
      isCreatorAccessResolved: true,
    });

    render(<Navbar />);

    expect(
      screen.queryByRole("link", { name: "Kreator" }),
    ).not.toBeInTheDocument();
  });

  it("merender tab Kreator untuk akun kreator", () => {
    render(<Navbar />);

    expect(screen.getByRole("link", { name: "Kreator" })).toHaveAttribute(
      "href",
      "/creator",
    );
  });
});