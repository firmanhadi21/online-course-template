import { useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { FilePenLine, Plus, ArrowLeft, Clock } from 'lucide-react';
import {
  getListCreatorBlogPostsQueryKey,
  useCreateCreatorBlogPost,
  useListCreatorBlogPosts,
} from '@workspace/api-client-react';
import { site } from '@workspace/site-config';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { useProgress } from '@/hooks/use-progress';
import { t, formatDate as formatLocaleDate } from '@/i18n';

function formatDate(value: string) {
  return formatLocaleDate(value, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function CreatorBlogDashboard() {
  const { isAuthLoading, isAuthenticated } = useProgress();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const postsQuery = useListCreatorBlogPosts({ query: { enabled: isAuthenticated && !isAuthLoading, queryKey: getListCreatorBlogPostsQueryKey() } });
  const createPost = useCreateCreatorBlogPost();

  useEffect(() => {
    if (!isAuthLoading && !isAuthenticated) setLocation('/sign-in?returnTo=/creator/blog');
  }, [isAuthLoading, isAuthenticated, setLocation]);

  const createDraft = () => {
    const slug = `artikel-${Date.now()}`;
    createPost.mutate({
      data: {
        slug,
        title: t('creator.blog.untitled'),
        excerpt: '',
        body: '',
        topic: t('creator.blog.defaultTopic'),
        tags: [],
        author: site.owner,
        readingTime: t('creator.blog.defaultReadingTime'),
        coverImage: null,
        status: 'draft',
      },
    }, {
      onSuccess: (post) => {
        void queryClient.invalidateQueries({ queryKey: getListCreatorBlogPostsQueryKey() });
        setLocation(`/creator/blog/${post.slug}`);
      },
      onError: () => toast({ title: t('creator.blog.createFailedTitle'), description: t('creator.blog.createFailedBody'), variant: 'destructive' }),
    });
  };

  return (
    <div className="min-h-screen bg-[#1F201C] text-[#F3F2E9]">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#1F201C]/90 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/creator" className="font-serif text-xl font-semibold tracking-tight">{site.name} <span className="text-[#bf5a46]">{t('creator.blog.brandSuffix')}</span></Link>
          <div className="flex items-center gap-3">
            <Link href="/blog"><Button variant="outline" size="sm" className="border-white/20 bg-transparent text-white hover:bg-white/10">{t('creator.blog.viewBlog')}</Button></Link>
            <Button onClick={createDraft} disabled={createPost.isPending} size="sm" className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90">{createPost.isPending ? t('creator.blog.creating') : <><Plus className="mr-2 h-4 w-4" />{t('creator.blog.newPost')}</>}</Button>
          </div>
        </div>
      </header>
      <main className="container mx-auto max-w-6xl px-4 py-12">
        <Link href="/creator" className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white"><ArrowLeft className="h-4 w-4" /> {t('creator.blog.backToCollection')}</Link>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-5">
          <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#bf5a46]">{t('creator.blog.eyebrow')}</p><h1 className="mt-2 font-serif text-4xl">{t('creator.blog.title')}</h1><p className="mt-3 max-w-xl text-white/60">{t('creator.blog.subtitle')}</p></div>
          <Button onClick={createDraft} disabled={createPost.isPending} className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90">{createPost.isPending ? t('creator.blog.creating') : <><Plus className="mr-2 h-4 w-4" />{t('creator.blog.newPost')}</>}</Button>
        </div>

        {postsQuery.isLoading ? <div className="mt-10 grid gap-5 md:grid-cols-2"><div className="h-48 animate-pulse rounded-xl bg-white/10" /><div className="h-48 animate-pulse rounded-xl bg-white/10" /></div>
          : postsQuery.isError ? <div className="mt-10 rounded-xl border border-red-400/30 bg-red-400/10 p-8 text-center text-red-100">{t('creator.blog.loadFailed')}</div>
          : postsQuery.data?.length === 0 ? <div className="mt-10 rounded-2xl border border-dashed border-white/15 p-14 text-center"><FilePenLine className="mx-auto h-11 w-11 text-white/30" /><h2 className="mt-5 font-serif text-2xl">{t('creator.blog.emptyTitle')}</h2><p className="mt-2 text-white/60">{t('creator.blog.emptyBody')}</p><Button onClick={createDraft} className="mt-6 bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90">{t('creator.blog.emptyCta')}</Button></div>
          : <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">{postsQuery.data?.map((post) => <Link key={post.slug} href={`/creator/blog/${post.slug}`} className="group rounded-xl border border-white/10 bg-[#282924] p-6 transition hover:border-white/20 hover:bg-[#2F302A]"><div className="flex items-start justify-between gap-3"><Badge className={post.status === 'published' ? 'border border-[#407B54]/30 bg-[#407B54]/20 text-[#6CC38A]' : 'border-0 bg-white/10 text-white/80'}>{post.status === 'published' ? t('creator.blog.published') : t('creator.blog.draft')}</Badge><span className="text-xs text-white/40">{post.topic}</span></div><h2 className="mt-5 font-serif text-xl text-white transition-colors group-hover:text-[#bf5a46]">{post.title}</h2><p className="mt-2 line-clamp-2 text-sm leading-relaxed text-white/60">{post.excerpt || t('creator.blog.noExcerpt')}</p><div className="mt-6 flex items-center gap-2 border-t border-white/10 pt-4 text-xs text-white/40"><Clock className="h-3.5 w-3.5" />{t('creator.blog.updated', { date: formatDate(post.updatedAt) })}</div></Link>)}</div>}
      </main>
    </div>
  );
}
