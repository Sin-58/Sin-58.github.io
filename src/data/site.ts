export const profile = {
  name: 'Sinccy',
  github: 'https://github.com/Sin-58',
  email: 'belovedccy@gmail.com',
  tagline: '电子信息工程在读',
  intro: '喜欢电路、代码和机器人。这里放着我做过的项目、学习笔记，还有生活中的片段。',
};
export const sections = [
  { id: 'projects', label: '项目', name: 'Project', summary: '电子制作、编程与实验。', empty: '暂时没有公开的项目。' },
  { id: 'notes', label: '笔记', name: 'Note', summary: '课堂笔记与解题思路。', empty: '暂时没有发布的笔记。' },
] as const;
export const blog = { id: 'blog', label: '日记', name: 'Blog', summary: '日常随笔与生活照片。' } as const;
export const modules = [...sections, blog];
export type Section = typeof sections[number];
export const base = import.meta.env.BASE_URL;
export const sectionURL = (section: typeof modules[number]) => base + section.id + '/';
