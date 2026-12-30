export const profile = {
  name: 'Sinccy',
  github: 'https://github.com/Sin-58',
  email: 'belovedccy@gmail.com',
  tagline: '电子信息工程在读，喜欢电路、代码和机器人。',
  intro: '我在学电子信息工程。做项目时，我喜欢把纸上的推导变成可以亲手调试的东西。有时是面包板上的一段电路，有时是浏览器里一条会动的曲线。',
  more: '如果你也在折腾类似的项目，欢迎写信交流。',
};

export const sections = [
  { id: 'projects', label: '项目', name: 'Projects', icon: 'folder', empty: '暂时没有公开的项目。' },
  { id: 'notes', label: '笔记', name: 'Notes', icon: 'notebook', empty: '暂时没有发布的笔记。' },
] as const;

export type Section = typeof sections[number];
export const base = import.meta.env.BASE_URL;
export const sectionURL = (section: Section) => base + section.id + '/';
