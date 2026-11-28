import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eye, EyeOff, ExternalLink, Save, Trash2 } from 'lucide-react';
import {
  type BlogPostInput,
  getGetBlogPostQueryKey,
  getGetCreatorBlogPostQueryKey,
  getListBlogPostsQueryKey,
  getListCreatorBlogPostsQueryKey,
  useDeleteCreatorBlogPost,
  useGetCreatorBlogPost,
  useUpdateCreatorBlogPost,
} from '@workspace/api-client-react';
import { site } from '@workspace/site-config';

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { sanitizeBlogHtml } from '@/lib/sanitize-html';
import { t } from '@/i18n';

const emptyPost: BlogPostInput = {
  slug: '',
  title: '',
  excerpt: '',
  body: '',
  topic: '',
  tags: [],
  author: site.owner,
  readingTime: t('creator.blog.defaultReadingTime'),
  coverImage: null,
  status: 'draft',
};

function getErrorMessage(error: unknown) {
  if (typeof error === 'object' && error !== null && 'data' in error) {
    const data = (error as { data?: { error?: unknown } }).data;
    if (data && typeof data.error === 'string') return data.error;
  }
  return t('creator.blogEditor.genericError');
}

export default function CreatorBlogEditor() {
  const { slug } = useParams<{ slug: string }>();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const postQuery = useGetCreatorBlogPost(slug ?? '', { query: { enabled: Boolean(slug), queryKey: getGetCreatorBlogPostQueryKey(slug ?? '') } });
  const updatePost = useUpdateCreatorBlogPost();
  const deletePost = useDeleteCreatorBlogPost();
  const [post, setPost] = useState<BlogPostInput>(emptyPost);
  const [tagsInput, setTagsInput] = useState('');
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    if (!postQuery.data) return;
    const { publishedAt: _publishedAt, createdAt: _createdAt, updatedAt: _updatedAt, ...input } = postQuery.data;
    setPost(input);
    setTagsInput(input.tags.join(', '));
  }, [postQuery.data]);

  const preview = useMemo(() => sanitizeBlogHtml(post.body), [post.body]);
  const change = <K extends keyof BlogPostInput>(key: K, value: BlogPostInput[K]) => setPost((current) => ({ ...current, [key]: value }));
  const buildPayload = (status = post.status): BlogPostInput => ({ ...post, status, tags: tagsInput.split(',').map((tag) => tag.trim()).filter(Boolean), coverImage: post.coverImage?.trim() || null });
  const save = (status = post.status) => {
    if (!slug) return;
    updatePost.mutate({ slug, data: buildPayload(status) }, {
      onSuccess: (saved) => {
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: getListCreatorBlogPostsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getListBlogPostsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getGetBlogPostQueryKey(saved.slug) }),
        ]);
        toast({ title: saved.status === 'published' ? t('creator.blogEditor.publishedTitle') : t('creator.blogEditor.savedTitle'), description: saved.status === 'published' ? t('creator.blogEditor.publishedBody') : t('creator.blogEditor.savedBody') });
        if (saved.slug !== slug) setLocation(`/creator/blog/${saved.slug}`);
      },
      onError: (error) => toast({ title: t('creator.blogEditor.saveFailed'), description: getErrorMessage(error), variant: 'destructive' }),
    });
  };
  const remove = () => {
    if (!slug) return;
    deletePost.mutate({ slug }, {
      onSuccess: () => {
        queryClient.removeQueries({ queryKey: getGetCreatorBlogPostQueryKey(slug) });
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: getListCreatorBlogPostsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getListBlogPostsQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getGetBlogPostQueryKey(slug) }),
        ]);
        toast({ title: t('creator.blogEditor.deletedTitle'), description: t('creator.blogEditor.deletedBody') });
        setLocation('/creator/blog');
      },
      onError: (error) => toast({ title: t('creator.blogEditor.deleteFailed'), description: getErrorMessage(error), variant: 'destructive' }),
    });
  };

  if (postQuery.isLoading) return <div className="min-h-screen bg-[#1F201C] p-12 text-white/60">{t('creator.blogEditor.loading')}</div>;
  if (postQuery.isError || !postQuery.data) return <div className="min-h-screen bg-[#1F201C] p-12 text-white"><Link href="/creator/blog" className="text-[#bf5a46]">{t('creator.blogEditor.backToBlog')}</Link><p className="mt-6">{t('creator.blogEditor.unavailable')}</p></div>;

  const publishing = post.status === 'published';
  return (
    <div className="min-h-screen bg-[#1F201C] text-[#F3F2E9]">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#1F201C]/90 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4">
          <Link href="/creator/blog" className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"><ArrowLeft className="h-4 w-4" /> {t('creator.blogEditor.allPosts')}</Link>
          <div className="flex items-center gap-2">
            {publishing && <Link href={`/blog/${post.slug}`}><Button variant="outline" size="sm" className="border-white/20 bg-transparent text-white hover:bg-white/10"><ExternalLink className="mr-2 h-4 w-4" />{t('creator.blogEditor.openPublic')}</Button></Link>}
            <Button type="button" variant="outline" size="sm" onClick={() => setPreviewing((value) => !value)} className="border-white/20 bg-transparent text-white hover:bg-white/10">{previewing ? <><EyeOff className="mr-2 h-4 w-4" />{t('creator.blogEditor.edit')}</> : <><Eye className="mr-2 h-4 w-4" />{t('creator.blogEditor.preview')}</>}</Button>
            <Button type="button" size="sm" onClick={() => save()} disabled={updatePost.isPending} className="bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90"><Save className="mr-2 h-4 w-4" />{updatePost.isPending ? t('creator.blogEditor.saving') : t('creator.blogEditor.save')}</Button>
          </div>
        </div>
      </header>
      <main className="container mx-auto max-w-7xl px-4 py-8 md:py-12">
        {previewing ? (
          <article className="mx-auto max-w-3xl rounded-2xl bg-[#FDFCF8] p-7 text-[#1F201C] md:p-12">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#bf5a46]">{post.topic || t('creator.blogEditor.topicPlaceholder')}</p><h1 className="mt-4 font-serif text-4xl leading-tight">{post.title || t('creator.blogEditor.titlePlaceholder')}</h1><p className="mt-5 text-lg leading-relaxed text-[#5e5c56]">{post.excerpt || t('creator.blogEditor.excerptPlaceholder')}</p><div className="mt-6 text-sm text-[#77736a]">{post.author} · {post.readingTime}</div>{post.coverImage && <img src={post.coverImage} alt="" className="mt-8 h-64 w-full rounded-xl object-cover" />}<div className="blog-prose mt-10 text-[1.05rem] leading-8" dangerouslySetInnerHTML={{ __html: preview || `<p>${t('creator.blogEditor.bodyPlaceholder')}</p>` }} />
          </article>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <section className="rounded-2xl border border-white/10 bg-[#282924] p-5 md:p-8">
              <div className="grid gap-6 md:grid-cols-2"><Field label={t('creator.blogEditor.fieldTitle')}><Input value={post.title} onChange={(event) => change('title', event.target.value)} className="border-white/15 bg-white/5 text-white" /></Field><Field label={t('creator.blogEditor.fieldSlug')}><Input value={post.slug} onChange={(event) => change('slug', event.target.value.toLowerCase().replace(/\s+/g, '-'))} className="border-white/15 bg-white/5 text-white" /></Field></div>
              <div className="mt-6"><Field label={t('creator.blogEditor.fieldExcerpt')}><Textarea value={post.excerpt} onChange={(event) => change('excerpt', event.target.value)} className="min-h-24 border-white/15 bg-white/5 text-white" placeholder={t('creator.blogEditor.fieldExcerptPlaceholder')} /></Field></div>
              <div className="mt-6"><Field label={t('creator.blogEditor.fieldBody')}><Textarea value={post.body} onChange={(event) => change('body', event.target.value)} className="min-h-[24rem] font-mono text-sm leading-6 border-white/15 bg-white/5 text-white" placeholder={t('creator.blogEditor.fieldBodyPlaceholder')} /><p className="mt-2 text-xs text-white/45">{t('creator.blogEditor.fieldBodyHelp')}</p></Field></div>
              <div className="mt-6 grid gap-6 md:grid-cols-2"><Field label={t('creator.blogEditor.fieldTopic')}><Input value={post.topic} onChange={(event) => change('topic', event.target.value)} className="border-white/15 bg-white/5 text-white" /></Field><Field label={t('creator.blogEditor.fieldTags')}><Input value={tagsInput} onChange={(event) => setTagsInput(event.target.value)} className="border-white/15 bg-white/5 text-white" /></Field><Field label={t('creator.blogEditor.fieldAuthor')}><Input value={post.author} onChange={(event) => change('author', event.target.value)} className="border-white/15 bg-white/5 text-white" /></Field><Field label={t('creator.blogEditor.fieldReadingTime')}><Input value={post.readingTime} onChange={(event) => change('readingTime', event.target.value)} className="border-white/15 bg-white/5 text-white" /></Field></div>
              <div className="mt-6"><Field label={t('creator.blogEditor.fieldCover')}><Input value={post.coverImage ?? ''} onChange={(event) => change('coverImage', event.target.value || null)} placeholder="https://…" className="border-white/15 bg-white/5 text-white" /></Field></div>
            </section>
            <aside className="space-y-4"><div className="rounded-2xl border border-white/10 bg-[#282924] p-5"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/45">{t('creator.blogEditor.status')}</p><p className="mt-3 font-serif text-xl">{publishing ? t('creator.blogEditor.published') : t('creator.blogEditor.draft')}</p><p className="mt-2 text-sm leading-relaxed text-white/60">{publishing ? t('creator.blogEditor.publishedHelp') : t('creator.blogEditor.draftHelp')}</p><Button type="button" onClick={() => save(publishing ? 'draft' : 'published')} disabled={updatePost.isPending} className="mt-5 w-full bg-[#bf5a46] text-white hover:bg-[#bf5a46]/90">{publishing ? t('creator.blogEditor.unpublish') : t('creator.blogEditor.publish')}</Button></div><AlertDialog><AlertDialogTrigger asChild><Button variant="outline" className="w-full border-red-400/30 bg-transparent text-red-300 hover:bg-red-400/10 hover:text-red-200"><Trash2 className="mr-2 h-4 w-4" />{t('creator.blogEditor.delete')}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t('creator.blogEditor.deleteConfirmTitle')}</AlertDialogTitle><AlertDialogDescription>{t('creator.blogEditor.deleteConfirmBody')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t('creator.blogEditor.cancel')}</AlertDialogCancel><AlertDialogAction onClick={remove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{t('creator.blogEditor.deleteConfirm')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></aside>
          </div>
        )}
      </main>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-2"><Label className="text-white/80">{label}</Label>{children}</div>;
}
