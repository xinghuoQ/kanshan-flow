export interface ShowcaseTopicPresetItem {
  id: string;
  label: string;
  query: string;
  tag: string;
  instantOffline: boolean;
}

export const SHOWCASE_TOPICS: ShowcaseTopicPresetItem[] = [
  {
    id: 'preset-agent-framework',
    label: '小团队选 AI Agent 框架',
    query: '有人调研过各大公司开源的AI Agent开发框架吗？',
    tag: '技术选型 · 秒开示范',
    instantOffline: true,
  },
  {
    id: 'live-offer-bytedance-tencent',
    label: '字节 vs 腾讯后端校招怎么选',
    query: '字节跳动和腾讯的后端校招怎么选',
    tag: '校招 Offer · 实时知乎',
    instantOffline: false,
  },
  {
    id: 'live-kaoyan-vs-work',
    label: '双非考研还是直接工作',
    query: '双非本科毕业，考研还是直接工作？',
    tag: '人生抉择 · 实时知乎',
    instantOffline: false,
  },
  {
    id: 'live-30-switch-ai',
    label: '30 岁转行 AI 值不值得',
    query: '30岁转行AI值不值得？',
    tag: '职业转型 · 实时知乎',
    instantOffline: false,
  },
];
