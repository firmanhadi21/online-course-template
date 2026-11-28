import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import CreatorEditor from './editor';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.stubGlobal('ResizeObserver', ResizeObserverStub);

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  deleteMutate: vi.fn(),
  setLocation: vi.fn(),
  toast: vi.fn(),
  courseOverride: null as Record<string, unknown> | null,
}));

vi.mock('wouter', () => ({
  useParams: () => ({ slug: 'exclusive-course' }),
  useLocation: () => ['/creator/exclusive-course', mocks.setLocation],
}));

vi.mock('@/hooks/use-progress', () => ({
  useProgress: () => ({ isAuthenticated: true, isAuthLoading: false }),
}));

vi.mock('@/hooks/use-toast', () => ({
  toast: mocks.toast,
}));

// Keep resource editing isolated from these course-control assertions.
vi.mock('./course-resources-editor', () => ({
  CourseResourcesEditor: () => null,
}));

vi.mock('@workspace/api-client-react', () => ({
  useGetCreatorCourse: () => ({
    data: mocks.courseOverride ?? {
      slug: 'exclusive-course',
      title: 'Kursus Eksklusif',
      shortDescription: 'Ringkasan',
      description: 'Deskripsi',
      type: 'course',
      topic: 'geospatial',
      language: 'Bahasa Indonesia',
      difficulty: 'beginner',
      estimatedTime: '1 jam',
      outcomes: [],
      featured: false,
      accent: 'blue',
      accessLevel: 'exclusive',
      modules: [],
      status: 'published',
      sortOrder: 0,
      updatedAt: new Date().toISOString(),
    },
    isLoading: false,
    error: null,
  }),
  useUpdateCreatorCourse: () => ({
    mutate: mocks.mutate,
    isPending: false,
  }),
  useDeleteCreatorCourse: () => ({
    mutate: mocks.deleteMutate,
    isPending: false,
  }),
  getGetCreatorCourseQueryKey: (slug: string) => [`/api/creator/courses/${slug}`],
  getListCreatorCoursesQueryKey: () => ['/api/creator/courses'],
  getListCoursesQueryKey: () => ['/api/courses'],
  getGetCourseQueryKey: (slug: string) => [`/api/courses/${slug}`],
}));

describe('CreatorEditor course controls', () => {
  beforeEach(() => {
    mocks.mutate.mockReset();
    mocks.deleteMutate.mockReset();
    mocks.setLocation.mockReset();
    mocks.toast.mockReset();
    mocks.courseOverride = null;
  });

  it.each(['free', 'exclusive'] as const)('lets a creator choose and save the preview lesson for a %s course', async (accessLevel) => {
    mocks.courseOverride = {
      slug: 'exclusive-course',
      title: 'Kursus Gratis',
      shortDescription: 'Ringkasan',
      description: 'Deskripsi',
      type: 'course',
      topic: 'geospatial',
      language: 'Bahasa Indonesia',
      difficulty: 'beginner',
      estimatedTime: '1 jam',
      outcomes: [],
      featured: false,
      accent: 'blue',
      accessLevel,
      modules: [{
        id: 'mod-1',
        title: 'Modul Pertama',
        previewLessonSlug: 'intro',
        lessons: [
          { slug: 'intro', title: 'Pengantar', duration: '5 menit', summary: '', content: '<p>Intro</p>' },
          { slug: 'deeper', title: 'Lebih Lanjut', duration: '5 menit', summary: '', content: '<p>Detail</p>' },
        ],
      }],
      status: 'published',
      sortOrder: 0,
      updatedAt: new Date().toISOString(),
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><CreatorEditor /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: 'Konten' }));
    const selector = screen.getByRole('combobox', { name: 'Pelajaran pratinjau gratis' }) as HTMLSelectElement;
    expect(selector.value).toBe('intro');
    fireEvent.change(selector, { target: { value: 'deeper' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(1));
    expect(mocks.mutate.mock.calls[0][0].data.modules[0].previewLessonSlug).toBe('deeper');
  });

  it('keeps the exclusive access value when unpublishing', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <CreatorEditor />
      </QueryClientProvider>,
    );

    const unpublish = await screen.findByRole('button', {
      name: /Batalkan penerbitan/i,
    });
    fireEvent.click(unpublish);

    await waitFor(() => {
      expect(mocks.mutate).toHaveBeenCalledTimes(1);
    });

    expect(mocks.mutate.mock.calls[0][0]).toMatchObject({
      slug: 'exclusive-course',
      data: {
        accessLevel: 'exclusive',
        status: 'draft',
      },
    });
  });

  it('requires confirmation before deleting a course', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <CreatorEditor />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('tab', { name: 'Pengaturan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hapus Kursus' }));

    expect(mocks.deleteMutate).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Hapus', hidden: true }));

    expect(mocks.deleteMutate).toHaveBeenCalledWith(
      { slug: 'exclusive-course' },
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });
});