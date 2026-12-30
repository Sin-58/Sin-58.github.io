export const profile = {
  name: 'Sinccy',
  github: 'https://github.com/Sin-58',
  email: 'belovedccy@gmail.com',
  tagline: '电子信息工程在读，喜欢电路、代码和机器人。',
  intro: '我在学电子信息工程。做项目时，我喜欢把纸上的推导变成可以亲手调试的东西。有时是面包板上的一段电路，有时是浏览器里一条会动的曲线。',
  more: '这里收录了我的课程实验和学习笔记。如果你也在折腾类似的项目，欢迎写信交流。',
};

export const projects = [
  {
    id: 'robot',
    title: '手写算式批改机器人',
    cover: 'robot',
    summary: '让机械臂把判题结果写回纸上。',
    tags: ['机器视觉', 'Python', 'Dobot'],
    note: 'calibration',
  },
  {
    id: 'convolution',
    title: '离散卷积可视化',
    cover: 'signal',
    summary: '逐步看清两个序列怎样翻转、滑动和求和。',
    tags: ['信号与系统', '交互演示'],
    note: 'convolution-steps',
  },
  {
    id: 'filter',
    title: 'RC 低通滤波器模拟器',
    cover: 'filter',
    summary: '调节电阻和电容，实时观察幅频曲线。',
    tags: ['模拟电路', '交互演示'],
    note: 'cutoff',
  },
] as const;
