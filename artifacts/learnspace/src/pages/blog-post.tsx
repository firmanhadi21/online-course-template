import { useMemo } from 'react';
import { Link, useParams } from 'wouter';
import { ArrowLeft, Clock, Tag } from 'lucide-react';
import { useGetBlogPost, useGetRelatedBlogPosts } from '@workspace/api-client-react';

import { ContentLoading } from '@/components/content-state';
import { Footer } from '@/components/footer';
import { Navbar } from '@/components/navbar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import NotFound from '@/pages/not-found';
import { sanitizeBlogHtml } from '@/lib/sanitize-html';
import { formatDate as formatLocaleDate, t } from '@/i18n';

function formatDate(value: string) {
  return formatLocaleDate(value, { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function BlogPost() {
  const { slug } = useParams<{ slug: string }>();
  const postQuery = useGetBlogPost(slug ?? '');
  const relatedQuery = useGetRelatedBlogPosts(slug ?? '', { query: { enabled: Boolean(slug), queryKey: ['/api/blog', slug, 'related'] } });
  const post = postQuery.data;
  const content = useMemo(() => (post ? sanitizeBlogHtml(post.body) : ''), [post]);

  if (postQuery.isLoading) return <div className="min-h-screen bg-background"><Navbar /><main className="pt-16"><ContentLoading label={t('blog.loading')} /></main><Footer /></div>;
  if (postQuery.isError) {
    const status = typeof postQuery.error === 'object' && postQuery.error !== null && 'status' in postQuery.error ? Number(postQuery.error.status) : 0;
    if (status === 404) return <NotFound />;
    return <div className="flex min-h-screen flex-col bg-background"><Navbar /><main className="flex flex-1 items-center justify-center px-4 pt-16"><div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center"><h1 className="font-serif text-2xl">{t('blog.loadError')}</h1><Button className="mt-6 rounded-full" onClick={() => void postQuery.refetch()}>{t('blog.retry')}</Button></div></main><Footer /></div>;
  }
  if (!post) return <NotFound />;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <article>
          <header className="border-b border-border/60 bg-card/30">
            <div className="container mx-auto max-w-4xl px-4 py-10 md:py-16">
              <Link href="/blog" className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-primary"><ArrowLeft className="h-4 w-4" /> {t('blog.backToBlog')}</Link>
              <div className="mt-9 flex flex-wrap gap-2"><Badge className="bg-primary/10 text-primary hover:bg-primary/10">{post.topic}</Badge>{post.tags.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}</div>
              <h1 className="mt-5 font-serif text-4xl font-medium leading-tight tracking-tight md:text-6xl">{post.title}</h1>
              <p className="mt-6 max-w-3xl text-xl leading-relaxed text-muted-foreground">{post.excerpt}</p>
              <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground"><span>{post.author}</span><span>{formatDate(post.publishedAt)}</span><span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" />{post.readingTime}</span></div>
            </div>
          </header>
          {post.coverImage && <img src={post.coverImage} alt="" className="mx-auto h-[22rem] w-full max-w-6xl object-cover md:mt-10 md:rounded-2xl" />}
          <div className="container mx-auto max-w-3xl px-4 py-12 md:py-20">
            <div className="mb-8 flex items-center gap-2 text-sm text-muted-foreground"><Tag className="h-4 w-4" />{post.tags.join(' · ')}</div>
            <div className="blog-prose text-[1.06rem] leading-8 text-foreground/90" dangerouslySetInnerHTML={{ __html: content }} />
          </div>
        </article>
        {relatedQuery.data && relatedQuery.data.length > 0 && (
          <section className="border-t border-border/60 bg-card/30">
            <div className="container mx-auto max-w-6xl px-4 py-12 md:py-16">
              <div className="mb-7 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-primary">{t('blog.keepReading')}</p>
                  <h2 className="mt-2 font-serif text-3xl font-medium">{t('blog.relatedTitle')}</h2>
                </div>
                <Link href="/blog" className="hidden text-sm text-primary hover:underline sm:block">{t('blog.seeAll')}</Link>
              </div>
              <div className="grid gap-5 md:grid-cols-3">
                {relatedQuery.data.map((related) => (
                  <Link key={related.slug} href={`/blog/${related.slug}`} className="group rounded-2xl border border-border/70 bg-card p-5 transition-shadow hover:shadow-lg">
                    <div className="mb-4 flex flex-wrap gap-2">
                      <Badge className="bg-primary/10 text-primary hover:bg-primary/10">{related.topic}</Badge>
                    </div>
                    <h3 className="font-serif text-xl leading-tight group-hover:text-primary">{related.title}</h3>
                    <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{related.excerpt}</p>
                    <span className="mt-5 inline-flex items-center gap-2 text-sm text-primary">{t('blog.readArticle')} <ArrowLeft className="h-4 w-4 rotate-180" /></span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}