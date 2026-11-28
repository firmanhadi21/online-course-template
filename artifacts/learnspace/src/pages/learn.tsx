import { useState, useMemo } from 'react';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { CourseCard } from '@/components/course-card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useListCourses } from '@workspace/api-client-react';
import { ContentLoading } from '@/components/content-state';
import { getCourseTypeLabel, getDifficultyLabel } from '@/lib/course-labels';
import { site } from '@workspace/site-config';
import { t } from '@/i18n';

export default function Catalogue() {
  const coursesQuery = useListCourses({ sort: 'published' });
  const courses = coursesQuery.data ?? [];
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState<string | null>(null);
  const [selectedDifficulty, setSelectedDifficulty] = useState<string | null>(null);

  const topics = Array.from(new Set(courses.map(c => c.topic)));
  const types = Array.from(new Set(courses.map(c => c.type)));
  const languages = Array.from(new Set(courses.map(c => c.language)));
  const difficulties = Array.from(new Set(courses.map(c => c.difficulty)));

  const filteredCourses = useMemo(() => {
    return courses.filter(course => {
      const matchesSearch = (course.title + course.description + course.shortDescription)
        .toLowerCase()
        .includes(searchQuery.toLowerCase());
      
      const matchesTopic = selectedTopic ? course.topic === selectedTopic : true;
      const matchesType = selectedType ? course.type === selectedType : true;
      const matchesLanguage = selectedLanguage ? course.language === selectedLanguage : true;
      const matchesDifficulty = selectedDifficulty ? course.difficulty === selectedDifficulty : true;

      return matchesSearch && matchesTopic && matchesType && matchesLanguage && matchesDifficulty;
    });
  }, [courses, searchQuery, selectedTopic, selectedType, selectedLanguage, selectedDifficulty]);

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedTopic(null);
    setSelectedType(null);
    setSelectedLanguage(null);
    setSelectedDifficulty(null);
  };

  const hasActiveFilters = searchQuery || selectedTopic || selectedType || selectedLanguage || selectedDifficulty;

  if (coursesQuery.isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16"><ContentLoading label={t('catalog.loading')} /></main>
        <Footer />
      </div>
    );
  }

  if (coursesQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main className="flex-1 pt-16">
          <div className="flex min-h-[60vh] items-center justify-center px-4">
            <div className="max-w-md rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
              <h1 className="text-2xl font-serif">{t('catalog.errorTitle')}</h1>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {t('catalog.errorBody', { site: site.name })}
              </p>
              <Button onClick={() => void coursesQuery.refetch()} className="mt-6 rounded-full">
                {t('catalog.retry')}
              </Button>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <Navbar />
      
      <main className="flex-1 pt-24 pb-24">
        <div className="container px-4 mx-auto max-w-6xl">
          <header className="mb-12 max-w-3xl">
            <h1 className="text-4xl md:text-5xl font-serif mb-6">{t('catalog.title')}</h1>
            <p className="text-xl text-muted-foreground text-balance">
              {t('catalog.intro')}
            </p>
          </header>

          <div className="flex flex-col lg:flex-row gap-8 items-start">
            {/* Sidebar Filters */}
            <aside className="w-full lg:w-64 shrink-0 space-y-8 bg-card/50 p-6 rounded-2xl border border-border/50">
              <div>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input 
                    placeholder={t('catalog.searchPlaceholder')}
                    className="pl-9 bg-background"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="font-medium flex items-center gap-2 text-sm uppercase tracking-wider text-muted-foreground">
                  <SlidersHorizontal className="w-4 h-4" /> {t('catalog.filter')}
                </h3>
                
                <div className="space-y-3">
                  <h4 className="text-sm font-medium">{t('catalog.filterTopic')}</h4>
                  <div className="flex flex-wrap gap-2">
                    {topics.map(topic => (
                      <Badge 
                        key={topic}
                        variant={selectedTopic === topic ? "default" : "outline"}
                        className="cursor-pointer"
                        onClick={() => setSelectedTopic(selectedTopic === topic ? null : topic)}
                      >
                        {topic}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <h4 className="text-sm font-medium">{t('catalog.filterType')}</h4>
                  <div className="flex flex-wrap gap-2">
                    {types.map(type => (
                      <Badge 
                        key={type}
                        variant={selectedType === type ? "secondary" : "outline"}
                        className={`cursor-pointer ${selectedType === type ? 'bg-primary/20 text-primary border-transparent' : ''}`}
                        onClick={() => setSelectedType(selectedType === type ? null : type)}
                      >
                        {getCourseTypeLabel(type)}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <h4 className="text-sm font-medium">{t('catalog.filterDifficulty')}</h4>
                  <div className="flex flex-col gap-2">
                    {difficulties.map(diff => (
                      <label key={diff} className="flex items-center gap-2 text-sm cursor-pointer hover:text-primary transition-colors">
                        <input 
                          type="radio" 
                          name="difficulty" 
                          className="accent-primary"
                          checked={selectedDifficulty === diff}
                          onChange={() => setSelectedDifficulty(diff)}
                          onClick={(e) => {
                            if (selectedDifficulty === diff) {
                              e.preventDefault();
                              setSelectedDifficulty(null);
                            }
                          }}
                        />
                        {getDifficultyLabel(diff)}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <h4 className="text-sm font-medium">{t('catalog.filterLanguage')}</h4>
                  <div className="flex flex-wrap gap-2">
                    {languages.map(language => (
                      <Badge
                        key={language}
                        variant={selectedLanguage === language ? "default" : "outline"}
                        className="cursor-pointer"
                        onClick={() => setSelectedLanguage(selectedLanguage === language ? null : language)}
                      >
                        {language}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>

              {hasActiveFilters && (
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={clearFilters}
                  className="w-full text-muted-foreground hover:text-foreground"
                >
                  <X className="w-4 h-4 mr-2" /> {t('catalog.clearAll')}
                </Button>
              )}
            </aside>

            {/* Results */}
            <div className="flex-1 min-w-0">
              <div className="mb-6 flex justify-between items-end">
                <h2 className="text-xl font-serif text-foreground/80">
                   {t('catalog.results', { count: filteredCourses.length })}
                </h2>
              </div>

              {filteredCourses.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {filteredCourses.map(course => (
                    <CourseCard key={course.slug} course={course} />
                  ))}
                </div>
              ) : (
                <div className="text-center py-24 bg-card/30 rounded-2xl border border-border/50 border-dashed">
                  <p className="text-lg text-muted-foreground mb-4">{t('catalog.empty')}</p>
                  <Button variant="outline" onClick={clearFilters}>{t('catalog.resetFilters')}</Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}
