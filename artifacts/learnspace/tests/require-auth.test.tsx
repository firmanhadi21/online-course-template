import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RequireAuth } from '../src/components/require-auth';
import { useAuth } from '@clerk/react';
import { Router } from 'wouter';

vi.mock('@clerk/react', () => ({
  useAuth: vi.fn(),
}));

describe('RequireAuth', () => {
  it('menampilkan status pemuatan saat autentikasi belum siap', () => {
    vi.mocked(useAuth).mockReturnValue({ isLoaded: false, userId: null } as any);
    render(
      <RequireAuth>
        <div data-testid="protected-content">Konten</div>
      </RequireAuth>
    );
    expect(screen.getByText(/Memverifikasi akun/)).toBeInTheDocument();
  });

  it('mengalihkan pengguna yang belum masuk', () => {
    vi.mocked(useAuth).mockReturnValue({ isLoaded: true, userId: null } as any);
    render(
      <Router>
        <RequireAuth>
          <div data-testid="protected-content">Konten</div>
        </RequireAuth>
      </Router>
    );
    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument();
  });

  it('menampilkan konten saat pengguna telah masuk', () => {
    vi.mocked(useAuth).mockReturnValue({ isLoaded: true, userId: 'user_123' } as any);
    render(
      <RequireAuth>
        <div data-testid="protected-content">Konten</div>
      </RequireAuth>
    );
    expect(screen.getByTestId('protected-content')).toBeInTheDocument();
  });
});
