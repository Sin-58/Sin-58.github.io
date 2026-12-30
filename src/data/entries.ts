import type { MarkdownInstance } from 'astro';
import { sectionURL, type Section } from './site';

type Meta = { title: string; category?: string; order?: number; summary?: string };
const sources = import.meta.glob<MarkdownInstance<Meta>>(
  ['../projects/*.md', '../notes/*.md'], { eager: true }
);

export function entriesFor(section: Section) {
  const directory = '../' + section.id + '/';
  return Object.entries(sources)
    .filter(([file]) => file.startsWith(directory))
    .map(([file, { frontmatter, Content }]) => {
      const slug = file.slice(directory.length, -3);
      if (!slug || /[\\/#?%]/.test(slug) || !frontmatter.title?.trim()) {
        throw new Error('请检查文件名及标题: ' + file);
      }
      return { ...frontmatter, slug, href: sectionURL(section) + encodeURIComponent(slug) + '/', Content };
    })
    .sort((a, b) => (b.order ?? 0) - (a.order ?? 0) || a.slug.localeCompare(b.slug));
}

export type Entry = ReturnType<typeof entriesFor>[number];
