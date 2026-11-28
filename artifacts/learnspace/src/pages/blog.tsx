import { Link, useLocation } from 'wouter';
import { ArrowRight, BookOpen, Clock, Filter, Search, Tag, X } from 'lucide-react';
import { useListBlogPosts } from '@workspace/api-client-react';
import { site } from '@workspace/site-config';

import { ContentLoading } from '@/components/content-state';
import { Footer } from '@/components/footer';
import { Navbar } from '@/components/navbar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDate as formatLocaleDate, t } from '@/i18n';

function formatDate(value: string) {
  return formatLocaleDate(value, { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function Blog() {
  const [, navigate] = useLocation();
  const searchParams = new URLSearchParams(window.location.search);
  const query = searchParams.get('q') ?? '';
  const topic = searchParams.get('topic') ?? '';
  const tag = searchParams.get('tag') ?? '';
  const filters = {
    ...(query ? { q: query } : {}),
    ...(topic ? { topic } : {}),
    ...(tag ? { tag } : {}),
  };
  const allPostsQuery = useListBlogPosts();
  const postsQuery = useListBlogPosts(filters);
  const posts = postsQuery.data ?? [];
  const allPosts = allPostsQuery.data ?? [];
  const topics = Array.from(new Set(allPosts.map((post) => post.topic))).sort();
  const tags = Array.from(new Set(allPosts.flatMap((post) => post.tags))).sort();

  function updateFilter(name: 'q' | 'topic' | 'tag', value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(name, value);
    else next.delete(name);
    const query = next.toString();
    navigate(query ? `/blog?${query}` : '/blog');
  }

  if (postsQuery.isLoading) {
    return <div className="min-h-screen bg-background"><Navbar /><main className="pt-16"><ContentLoading label={t('blog.loading')} /></main><Footer /></div>;
  }

  if (postsQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex flex-1 items-center justify-center px-4 pt-16">
          <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center">
            <h1 className="font-serif text-2xl">{t('blog.loadError')}</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t('blog.loadErrorBody')}</p>
            <Button className="mt-6 rounded-full" onClick={() => void postsQuery.refetch()}>{t('blog.retry')}</Button>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const filtered = Boolean(query || topic || tag);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <section className="border-b border-border/60 bg-card/30">
          <div className="container mx-auto max-w-6xl px-4 py-16 md:py-24">
            <div className="max-w-3xl">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[0.22em] text-primary">{t('blog.eyebrow', { site: site.name })}</p>
              <h1 className="font-serif text-4xl font-medium tracking-tight md:text-6xl">{t('blog.title')}</h1>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">{t('blog.subtitle')}</p>
            </div>
          </div>
        </section>

        <section className="container mx-auto max-w-6xl px-4 py-14 md:py-20">
          <div className="mb-10 rounded-2xl border border-border/70 bg-card p-5 md:p-6">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold">
              <Filter className="h-4 w-4 text-primary" /> {t('blog.filterHeading')}
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="grid gap-2 text-sm md:col-span-3">
                <span className="text-muted-foreground">{t('blog.searchLabel')}</span>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={query}
                    onChange={(event) => updateFilter('q', event.target.value)}
                    placeholder={t('blog.searchPlaceholder')}
                    aria-label={t('blog.searchAria')}
                    className="h-11 pl-9"
                  />
                </div>
              </label>
              <label className="grid gap-2 text-sm">
                <span className="text-muted-foreground">{t('blog.topic')}</span>
                <select value={topic} onChange={(event) => updateFilter('topic', event.target.value)} className="h-11 rounded-lg border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring">
                  <option value="">{t('blog.allTopics')}</option>
                  {topics.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              <label className="grid gap-2 text-sm">
                <span className="text-muted-foreground">{t('blog.tag')}</span>
                <select value={tag} onChange={(event) => updateFilter('tag', event.target.value)} className="h-11 rounded-lg border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring">
                  <option value="">{t('blog.allTags')}</option>
                  {tags.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            </div>
            {filtered && (
              <button type="button" onClick={() => navigate('/blog')} className="mt-4 inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
                <X className="h-4 w-4" /> {t('blog.clearFilters')}
              </button>
            )}
          </div>
          {posts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-12 text-center">
              <BookOpen className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
              <h2 className="font-serif text-2xl">{filtered ? t('blog.noMatch') : t('blog.empty')}</h2>
              <p className="mt-3 text-muted-foreground">{filtered ? t('blog.noMatchBody') : t('blog.emptyBody')}</p>
            </div>
          ) : (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {posts.map((post) => (
                <article key={post.slug} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border/70 bg-card transition-shadow hover:shadow-lg">
                  {post.coverImage ? (
                    <img src={post.coverImage} alt="" className="h-44 w-full object-cover" />
                  ) : (
                    <div className="flex h-44 items-end bg-[radial-gradient(circle_at_20%_20%,hsl(var(--primary)/.25),transparent_42%),linear-gradient(135deg,hsl(var(--muted)),hsl(var(--card)))] p-6">
                      <span className="font-serif text-3xl italic text-foreground/70">{site.name}</span>
                    </div>
                  )}
                  <div className="flex flex-1 flex-col p-6">
                    <div className="mb-4 flex flex-wrap gap-2">
                      <Badge className="bg-primary/10 text-primary hover:bg-primary/10">{post.topic}</Badge>
                    </div>
                    <h2 className="font-serif text-2xl font-medium leading-tight transition-colors group-hover:text-primary">{post.title}</h2>
                    <p className="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">{post.excerpt}</p>
                    <div className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
                      <span>{post.author}</span>
                      <span>{formatDate(post.publishedAt)}</span>
                      <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{post.readingTime}</span>
                    </div>
                    <div className="mt-5 flex items-center gap-2 text-sm font-medium text-primary">
                      <Link href={`/blog/${post.slug}`} className="inline-flex items-center gap-2">{t('blog.readArticle')} <ArrowRight className="h-4 w-4" /></Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          {posts.length > 0 && (
            <div className="mt-12 flex items-center gap-2 text-sm text-muted-foreground"><Tag className="h-4 w-4" />{t('blog.publishedCount', { count: posts.length })}</div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
