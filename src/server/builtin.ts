import type { PromptTemplate } from "../shared/types.ts";

const SEED_TIME = "2026-12-25T00:00:00.000Z";

export function createBuiltinTemplates(): PromptTemplate[] {
  const rows: Array<Omit<PromptTemplate, "order" | "enabled" | "source" | "createdAt" | "updatedAt">> = [
    {
      id: "builtin-wechat-article",
      name: "公众号文章",
      description: "围绕选题撰写完整推文",
      scene: "writing",
      icon: "pen",
      starred: true,
      body: "请以「{{文章主题:第一次和下属做一对一沟通}}」为题，为{{目标读者:新任主管}}写一篇公众号文章。语气{{表达风格:自然亲切|专业严谨|轻松幽默|简洁克制}}，从一个具体场景切入，结合实例提出实用建议，结尾给读者留一个可以马上尝试的行动。",
    },
    {
      id: "builtin-proposal-review",
      name: "方案评审",
      description: "核对前提，梳理风险和取舍",
      scene: "analysis",
      icon: "chart",
      starred: true,
      body: "请从实际目标出发评审这份方案。核对关键前提和已有证据，区分事实与推断。按影响排序说明存在的问题、可能的后果和修改建议。最后明确推荐方案与下一步。",
    },
    {
      id: "builtin-code-review",
      name: "代码审查",
      description: "定位缺陷并给出修改建议",
      scene: "code",
      icon: "code",
      starred: false,
      body: "审查{{审查范围:本次代码变更}}，重点关注{{关注点:状态一致性与错误处理}}。先说明会导致实际故障的问题，标注文件位置、触发条件与影响，给出最小修改建议。没有发现的问题无需列出。",
    },
    {
      id: "builtin-short-video-script",
      name: "短视频脚本",
      description: "规划口播、画面和节奏",
      scene: "writing",
      icon: "movie",
      starred: false,
      body: "以「{{视频主题:如何开好第一次一对一会议}}」为题，写一份{{视频时长:60 秒|30 秒|90 秒|3 分钟}}的短视频脚本。开头提出观众关心的问题，正文结合一个场景展开，结尾给出行动建议。按时间段列出口播、画面和字幕。",
    },
    {
      id: "builtin-meeting-notes",
      name: "会议纪要",
      description: "提取决策、负责人和待办",
      scene: "office",
      icon: "list",
      starred: false,
      body: "请整理{{会议日期:date}}的会议记录，分为结论、待办和未决事项。用表格列出负责人和完成时间，原文未说明的内容标注「待确认」。",
    },
    {
      id: "builtin-pro-translate",
      name: "专业翻译",
      description: "保留术语、数字和原文格式",
      scene: "translate",
      icon: "translate",
      starred: false,
      body: "请将下文翻译成{{目标语言:简体中文|英文|日文|德文}}。保留专有名词、数字、引用和原有段落结构。术语在全文中保持一致。只输出译文。",
    },
    {
      id: "builtin-concept-explain",
      name: "概念讲解",
      description: "从实例出发解释复杂知识",
      scene: "teach",
      icon: "book",
      starred: false,
      body: "请向{{学习对象:初学者}}解释「{{概念:机会成本}}」。从一个熟悉的例子讲起，解释它的作用和适用范围，再用一个小问题检验理解。",
    },
    {
      id: "builtin-concise-rewrite",
      name: "精简表达",
      description: "删去冗余，保留核心信息",
      scene: "writing",
      icon: "file",
      starred: false,
      body: "精简下文，去掉重复表述和无关修饰。保留结论、数据、专有名词和限制条件，保持原有语气。只输出改写后的正文。",
    },
  ];

  return rows.map((item, idx) => ({
    ...item,
    order: idx,
    enabled: true,
    source: "builtin",
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  }));
}
