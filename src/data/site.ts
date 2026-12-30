export const profile = {
  name: 'Sinccy',
  github: 'https://github.com/Sin-58',
  email: 'belovedccy@gmail.com',
  tagline: '电子信息工程 pku',
  intro: '努力记录我的生活，不然我的回忆是一片空白',
};
export const sections = [
  { id: 'projects', label: '项目', name: 'Project', summary: '项目', empty: '暂时没有公开的项目。' },
  { id: 'notes', label: '笔记', name: 'Note', summary: '记录值得思考的东西', empty: '暂时没有发布的笔记。' },
] as const;
export const blog = { id: 'blog', label: '日记', name: 'Blog', summary: '日常随笔与生活照片。' } as const;
export const modules = [...sections, blog];
export type Section = typeof sections[number];
export const base = import.meta.env.BASE_URL;
export const sectionURL = (section: typeof modules[number]) => base + section.id + '/';
