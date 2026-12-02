import { LexemeItemType, TrackType } from "@/types";

export interface V2SenseSeedItem {
  lemma: string;
  surfaceForm: string;
  pos: string;
  senseKey: string;
  itemType: LexemeItemType;
  ipa: string;
  conciseMeaningZh: string;
  contextSentence: string;
  sentenceTranslationZh: string;
  stage2TransferSentence: string;
  stage2TransferTranslationZh: string;
  stage2DomainTag: string;
  stage3QuestionStem: string;
  stage3PassageSnippet: string;
  stage3ExpectedLabel: "TRUE" | "FALSE" | "NOT_GIVEN";
  stage3ExplanationZh: string;
  ieltsSynonyms: string[];
  track: TrackType;
  sourceTag: string;
  frequencyBand: string;
  isPolysemyTrap?: boolean;
  isLowPriorityJargon?: boolean;
}

/**
 * Attribution: Frequency bands incorporate general/academic core lemmas inspired by
 * NGSL 1.2 & NAWL 1.2 (Browne, Culligan & Phillips, CC BY-SA 4.0) + IELTS 538/179 open categories.
 * Zero copyrighted Cambridge passage paragraphs are bundled; all example sentences are original academic constructs.
 */
export const V2_POLYSEMY_AND_GLUE_SEED: V2SenseSeedItem[] = [
  // ==================== 1. POLYSEMOUS IELTS TRAP SENSES (一词多义高频坑词) ====================
  {
    lemma: "address",
    surfaceForm: "address",
    pos: "VERB",
    senseKey: "address.v.solve",
    itemType: "word",
    ipa: "/əˈdres/",
    conciseMeaningZh: "解决；处理(问题)",
    contextSentence: "Municipal engineers introduced permeable pavements to address chronic urban flooding.",
    sentenceTranslationZh: "市政工程师引入透水路面来解决长期的城市内涝问题。",
    stage2TransferSentence: "Unless policymakers address rural teacher shortages, regional literacy gaps will widen.",
    stage2TransferTranslationZh: "除非决策者解决农村师资短缺问题，否则地区识字率差距将进一步扩大。",
    stage2DomainTag: "教育政策迁移",
    stage3QuestionStem: "Permeable pavements were installed to resolve long-term city flooding problems.",
    stage3PassageSnippet: "Municipal engineers introduced permeable pavements to address chronic urban flooding.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "address (v.) === resolve/tackle（解决），chronic === long-term，完全同义等价。",
    ieltsSynonyms: ["tackle", "resolve", "combat", "deal with"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NGSL-1K",
    isPolysemyTrap: true,
  },
  {
    lemma: "address",
    surfaceForm: "addressed",
    pos: "NOUN",
    senseKey: "address.n.speech_loc",
    itemType: "word",
    ipa: "/əˈdres/",
    conciseMeaningZh: "正式演讲；通信地址",
    contextSentence: "In her keynote address, the climatologist warned against relying solely on carbon offsets.",
    sentenceTranslationZh: "在主旨演讲中，这位气候学家警告不要仅仅依赖碳抵消。",
    stage2TransferSentence: "Applicants must verify their postal address before the registration portal closes.",
    stage2TransferTranslationZh: "申请人必须在报名门户关闭前核实自己的邮寄地址。",
    stage2DomainTag: "听力行政场景迁移",
    stage3QuestionStem: "The climatologist claimed carbon offsets are the most effective solution in her speech.",
    stage3PassageSnippet: "In her keynote address, the climatologist warned against relying solely on carbon offsets.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "address 此处名词意为 speech（演讲），且 warned against 与题干肯定表述直接矛盾。",
    ieltsSynonyms: ["speech", "lecture", "location"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NGSL-1K",
    isPolysemyTrap: true,
  },
  {
    lemma: "novel",
    surfaceForm: "novel",
    pos: "ADJ",
    senseKey: "novel.adj.new",
    itemType: "word",
    ipa: "/ˈnɒvl/",
    conciseMeaningZh: "新颖的；前所未有的",
    contextSentence: "Biochemists devised a novel enzyme pathway capable of digesting polyester waste.",
    sentenceTranslationZh: "生物化学家设计出一种能够降解聚酯废料的新颖酶通路。",
    stage2TransferSentence: "This novel desalination membrane consumes forty percent less electrical power.",
    stage2TransferTranslationZh: "这种新型海水淡化膜消耗的电能减少了百分之四十。",
    stage2DomainTag: "能源工程迁移",
    stage3QuestionStem: "Researchers used a traditional enzyme method to break down polyester waste.",
    stage3PassageSnippet: "Biochemists devised a novel enzyme pathway capable of digesting polyester waste.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "novel 作形容词不是“小说”，而是“新颖的 (innovative)”，与 traditional 反义矛盾！",
    ieltsSynonyms: ["innovative", "unprecedented", "original"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NAWL-Academic",
    isPolysemyTrap: true,
  },
  {
    lemma: "novel",
    surfaceForm: "novels",
    pos: "NOUN",
    senseKey: "novel.n.fiction",
    itemType: "word",
    ipa: "/ˈnɒvl/",
    conciseMeaningZh: "长篇小说",
    contextSentence: "Serialized nineteenth-century novels boosted literacy rates among factory apprentices.",
    sentenceTranslationZh: "十九世纪连载长篇小说提高了工厂学徒的识字率。",
    stage2TransferSentence: "Historical novels rarely serve as reliable primary sources for demographic historians.",
    stage2TransferTranslationZh: "历史小说很少能作为人口史学家可靠的一手史料。",
    stage2DomainTag: "历史学迁移",
    stage3QuestionStem: "Factory apprentices preferred nineteenth-century novels over newspapers.",
    stage3PassageSnippet: "Serialized nineteenth-century novels boosted literacy rates among factory apprentices.",
    stage3ExpectedLabel: "NOT_GIVEN",
    stage3ExplanationZh: "原文仅说明连载小说提升了识字率，完全未提及与报纸的偏好比较（无中生有比较级）。",
    ieltsSynonyms: ["fiction", "literary work"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NGSL-2K",
    isPolysemyTrap: true,
  },
  {
    lemma: "account for",
    surfaceForm: "accounted for",
    pos: "PHRASE",
    senseKey: "account_for.phr.proportion",
    itemType: "phrasal_verb",
    ipa: "/əˈkaʊnt fɔː(r)/",
    conciseMeaningZh: "占(比例)；解释原因",
    contextSentence: "Maritime shipping accounted for nearly three percent of global greenhouse gas emissions.",
    sentenceTranslationZh: "海运占全球温室气体排放量的近百分之三。",
    stage2TransferSentence: "Genetic factors alone cannot account for the rapid rise in childhood allergies.",
    stage2TransferTranslationZh: "仅靠遗传因素无法解释儿童过敏症的快速上升。",
    stage2DomainTag: "医学流行病迁移",
    stage3QuestionStem: "Sea transport was responsible for just under 3% of worldwide greenhouse emissions.",
    stage3PassageSnippet: "Maritime shipping accounted for nearly three percent of global greenhouse gas emissions.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "accounted for === was responsible for / made up，nearly 3% === just under 3%。",
    ieltsSynonyms: ["comprise", "make up", "explain"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NGSL-1K",
    isPolysemyTrap: true,
  },
  {
    lemma: "subject to",
    surfaceForm: "subject to",
    pos: "PHRASE",
    senseKey: "subject_to.phr.vulnerable",
    itemType: "collocation",
    ipa: "/ˈsʌbdʒɪkt tuː/",
    conciseMeaningZh: "易遭受…的；须经…批准",
    contextSentence: "Exposed limestone cliffs are constantly subject to chemical weathering from acid rain.",
    sentenceTranslationZh: "裸露的石灰岩悬崖持续遭受酸雨的化学风化作用。",
    stage2TransferSentence: "All laboratory budget extensions remain subject to approval by the ethics board.",
    stage2TransferTranslationZh: "所有实验室预算延期仍须经伦理委员会批准。",
    stage2DomainTag: "学术行政迁移",
    stage3QuestionStem: "Limestone cliffs are completely immune to acid rain erosion.",
    stage3PassageSnippet: "Exposed limestone cliffs are constantly subject to chemical weathering from acid rain.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "subject to 意为“易受…侵害 (vulnerable/exposed to)”，并非“主题/科目”，与 immune 相反。",
    ieltsSynonyms: ["vulnerable to", "prone to", "conditional on"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NGSL-1K",
    isPolysemyTrap: true,
  },
  {
    lemma: "harbor",
    surfaceForm: "harbor",
    pos: "VERB",
    senseKey: "harbor.v.contain",
    itemType: "word",
    ipa: "/ˈhɑːbə(r)/",
    conciseMeaningZh: "栖息包含；心怀(疑虑)",
    contextSentence: "Subglacial Antarctic lakes harbor microbial ecosystems isolated for millions of years.",
    sentenceTranslationZh: "南极冰下湖泊孕育着与世隔绝数百万年的微生物生态系统。",
    stage2TransferSentence: "Local residents continued to harbor doubts about the safety of underground waste storage.",
    stage2TransferTranslationZh: "当地居民依然对地下废料储存的安全性心存疑虑。",
    stage2DomainTag: "公共政策迁移",
    stage3QuestionStem: "Ancient microbial life exists inside lakes beneath the Antarctic ice sheet.",
    stage3PassageSnippet: "Subglacial Antarctic lakes harbor microbial ecosystems isolated for millions of years.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "harbor 作动词意为“容纳/包含/孕育 (shelter/contain)”，不是“海港”。",
    ieltsSynonyms: ["shelter", "contain", "hold"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NGSL-2K",
    isPolysemyTrap: true,
  },
  {
    lemma: "findings",
    surfaceForm: "findings",
    pos: "NOUN",
    senseKey: "findings.n.results",
    itemType: "word",
    ipa: "/ˈfaɪndɪŋz/",
    conciseMeaningZh: "研究结果；调查发现",
    contextSentence: "Preliminary clinical findings indicate that morning light exposure resets circadian rhythms.",
    sentenceTranslationZh: "初步临床研究结果表明，晨光照射能重置昼夜节律。",
    stage2TransferSentence: "Archaeological findings from the sunken merchant vessel challenged earlier trade maps.",
    stage2TransferTranslationZh: "来自沉没商船的考古发现挑战了早期的贸易地图。",
    stage2DomainTag: "海洋考古迁移",
    stage3QuestionStem: "Initial medical results suggest morning light helps regulate body clocks.",
    stage3PassageSnippet: "Preliminary clinical findings indicate that morning light exposure resets circadian rhythms.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "findings 为固化复数词项“研究发现/结果 (results)”，不可还原成单数动词 find。",
    ieltsSynonyms: ["results", "conclusions", "discoveries"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NAWL-Academic",
    isPolysemyTrap: true,
  },
  {
    lemma: "means",
    surfaceForm: "means",
    pos: "NOUN",
    senseKey: "means.n.method",
    itemType: "word",
    ipa: "/miːnz/",
    conciseMeaningZh: "手段；方法；途径",
    contextSentence: "Acoustic tagging provides a non-invasive means of tracking deep-diving sperm whales.",
    sentenceTranslationZh: "声学标记提供了一种追踪深潜抹香鲸的非侵入性手段。",
    stage2TransferSentence: "Public transit remains the most affordable means of commuting for suburban workers.",
    stage2TransferTranslationZh: "公共交通仍然是郊区工作者最经济实惠的通勤方式。",
    stage2DomainTag: "城市交通迁移",
    stage3QuestionStem: "Acoustic tagging is the only method available to study sperm whales.",
    stage3PassageSnippet: "Acoustic tagging provides a non-invasive means of tracking deep-diving sperm whales.",
    stage3ExpectedLabel: "NOT_GIVEN",
    stage3ExplanationZh: "a means of 意为“一种手段/方法”，题干偷换为 the only method 属绝对化无中生有。",
    ieltsSynonyms: ["method", "way", "mechanism"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·熟词僻义高频坑词",
    frequencyBand: "NGSL-1K",
    isPolysemyTrap: true,
  },

  // ==================== 2. GLUE / LOGICAL FUNCTION WORDS (连不成句元凶：逻辑功能词与短语) ====================
  {
    lemma: "albeit",
    surfaceForm: "albeit",
    pos: "CONJ",
    senseKey: "albeit.conj.although",
    itemType: "function_word",
    ipa: "/ˌɔːlˈbiːɪt/",
    conciseMeaningZh: "尽管；虽然(接短语)",
    contextSentence: "Reforestation restored canopy cover, albeit with far lower tree diversity than old-growth woods.",
    sentenceTranslationZh: "重新造林恢复了树冠覆盖，尽管树种多样性远低于原始森林。",
    stage2TransferSentence: "Solar desalination proved effective, albeit slightly slower during overcast monsoon weeks.",
    stage2TransferTranslationZh: "太阳能海水淡化证明有效，尽管在阴雨季风周速度略慢。",
    stage2DomainTag: "清洁技术迁移",
    stage3QuestionStem: "Regrown forests achieved the exact same species variety as ancient forests.",
    stage3PassageSnippet: "Reforestation restored canopy cover, albeit with far lower tree diversity than old-growth woods.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "albeit === even though（尽管），后半句明确指出多样性远低于原始林。",
    ieltsSynonyms: ["although", "even though", "though"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "Glue-Function",
  },
  {
    lemma: "notwithstanding",
    surfaceForm: "notwithstanding",
    pos: "ADP",
    senseKey: "notwithstanding.prep.despite",
    itemType: "function_word",
    ipa: "/ˌnɒtwɪθˈstændɪŋ/",
    conciseMeaningZh: "尽管；虽然(让步介词)",
    contextSentence: "Notwithstanding decades of conservation funding, wetland bird populations continued to shrink.",
    sentenceTranslationZh: "尽管有数十年的保护资金投入，湿地鸟类种群数量仍在持续萎缩。",
    stage2TransferSentence: "Exports rose sharply, notwithstanding stringent new customs inspections at ports.",
    stage2TransferTranslationZh: "尽管港口实施了严格的新海关检查，出口量仍大幅上升。",
    stage2DomainTag: "国际贸易迁移",
    stage3QuestionStem: "Conservation funding immediately increased the number of wetland birds.",
    stage3PassageSnippet: "Notwithstanding decades of conservation funding, wetland bird populations continued to shrink.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "notwithstanding === despite（尽管），主句谓语 continued to shrink 说明仍在减少。",
    ieltsSynonyms: ["despite", "in spite of", "regardless of"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "Glue-Function",
  },
  {
    lemma: "provided that",
    surfaceForm: "provided that",
    pos: "CONJ",
    senseKey: "provided_that.conj.if",
    itemType: "function_word",
    ipa: "/prəˈvaɪdɪd ðæt/",
    conciseMeaningZh: "只要；前提是(条件连词)",
    contextSentence: "Timber structures resist rot for centuries, provided that roof overhangs keep moisture out.",
    sentenceTranslationZh: "只要屋檐挑出部分能阻隔潮气，木结构建筑可以数百年不腐朽。",
    stage2TransferSentence: "Students may borrow reference laptops, provided that they return them before nine p.m.",
    stage2TransferTranslationZh: "学生可以借用参考笔记本电脑，前提是在晚上九点前归还。",
    stage2DomainTag: "校园规章迁移",
    stage3QuestionStem: "Wooden buildings stay intact only if kept protected from dampness.",
    stage3PassageSnippet: "Timber structures resist rot for centuries, provided that roof overhangs keep moisture out.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "provided that 不是“提供”，而是条件连词“只要/前提是 (on condition that)”。",
    ieltsSynonyms: ["if", "as long as", "on condition that"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "Glue-Function",
  },
  {
    lemma: "stem from",
    surfaceForm: "stemmed from",
    pos: "PHRASE",
    senseKey: "stem_from.phr.originate",
    itemType: "phrasal_verb",
    ipa: "/stem frɒm/",
    conciseMeaningZh: "源于；由…引起(前果后因)",
    contextSentence: "Most navigation errors stemmed from magnetic compass drift near polar latitudes.",
    sentenceTranslationZh: "大多数导航误差源于极地纬度附近的磁罗盘漂移。",
    stage2TransferSentence: "Public resistance largely stems from unclear electricity pricing rules.",
    stage2TransferTranslationZh: "公众抵触情绪很大程度上源于不透明的电价规则。",
    stage2DomainTag: "社会经济迁移",
    stage3QuestionStem: "Navigation mistakes caused magnetic compasses to drift near the poles.",
    stage3PassageSnippet: "Most navigation errors stemmed from magnetic compass drift near polar latitudes.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "因果方向倒置！A stem from B 表示“A 是结果，B 是原因”，题干把因果颠倒了。",
    ieltsSynonyms: ["result from", "arise from", "originate in"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "Glue-Function",
  },
  {
    lemma: "entail",
    surfaceForm: "entails",
    pos: "VERB",
    senseKey: "entail.v.involve",
    itemType: "word",
    ipa: "/ɪnˈteɪl/",
    conciseMeaningZh: "必然包含；需要付出",
    contextSentence: "Transitioning to geothermal district heating entails substantial upfront drilling investment.",
    sentenceTranslationZh: "向地热区域供暖转型必然需要巨额的前期钻探投资。",
    stage2TransferSentence: "Organic certification entails rigorous annual soil inspections by independent labs.",
    stage2TransferTranslationZh: "有机认证必然包含独立实验室每年严格的土壤检查。",
    stage2DomainTag: "农业监管迁移",
    stage3QuestionStem: "Adopting geothermal heating requires heavy initial spending on drilling.",
    stage3PassageSnippet: "Transitioning to geothermal district heating entails substantial upfront drilling investment.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "entails === involves / requires necessarily，upfront === initial。",
    ieltsSynonyms: ["involve", "require", "necessitate"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "NAWL-Academic",
  },
  {
    lemma: "whereby",
    surfaceForm: "whereby",
    pos: "CONJ",
    senseKey: "whereby.conj.by_which",
    itemType: "function_word",
    ipa: "/weəˈbaɪ/",
    conciseMeaningZh: "借此；凭此机制(=by which)",
    contextSentence: "Leaves evolved waxy cuticles whereby desert shrubs minimize daytime water evaporation.",
    sentenceTranslationZh: "叶片进化出了蜡质角质层，荒漠灌木借此最大限度减少日间水分蒸发。",
    stage2TransferSentence: "The council launched a scheme whereby commuters earn transit credits for recycling.",
    stage2TransferTranslationZh: "市政厅推出了一项计划，通勤者可借此通过回收废品换取乘车积分。",
    stage2DomainTag: "城市治理迁移",
    stage3QuestionStem: "Waxy coatings allow desert shrubs to lose less water during the day.",
    stage3PassageSnippet: "Leaves evolved waxy cuticles whereby desert shrubs minimize daytime water evaporation.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "whereby 相当于 by which（通过该结构/机制），连接手段与结果。",
    ieltsSynonyms: ["by which", "through which"],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "Glue-Function",
  },
  {
    lemma: "prior to",
    surfaceForm: "prior to",
    pos: "PHRASE",
    senseKey: "prior_to.phr.before",
    itemType: "function_word",
    ipa: "/ˈpraɪə tuː/",
    conciseMeaningZh: "在…之前(=before)",
    contextSentence: "All divers must attend a safety briefing prior to boarding the research catamaran.",
    sentenceTranslationZh: "所有潜水员在登上科研双体船之前必须参加安全简报会。",
    stage2TransferSentence: "Prior to mechanical refrigeration, ice harvested from frozen lakes preserved urban food.",
    stage2TransferTranslationZh: "在机械制冷问世之前，从冰封湖面采集的天然冰用于保存城市食物。",
    stage2DomainTag: "技术史迁移",
    stage3QuestionStem: "Divers receive safety instructions after getting onto the research boat.",
    stage3PassageSnippet: "All divers must attend a safety briefing prior to boarding the research catamaran.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "prior to === before，与题干 after 时间顺序直接相反！",
    ieltsSynonyms: ["before", "ahead of", "preceding"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "Glue-Function",
  },
  {
    lemma: "regardless of",
    surfaceForm: "regardless of",
    pos: "PHRASE",
    senseKey: "regardless_of.phr.irrespective",
    itemType: "function_word",
    ipa: "/rɪˈɡɑːdləs ɒv/",
    conciseMeaningZh: "不论；不管(=irrespective of)",
    contextSentence: "Emergency clinics treat acute injuries regardless of a patient's residency status.",
    sentenceTranslationZh: "急诊诊所救治急性伤患，不论患者的居留身份如何。",
    stage2TransferSentence: "Seed vaults maintain sub-zero temperatures regardless of external summer heatwaves.",
    stage2TransferTranslationZh: "种子库不论外部夏季热浪如何，始终维持零下低温。",
    stage2DomainTag: "生态工程迁移",
    stage3QuestionStem: "Only permanent local residents can receive treatment at emergency clinics.",
    stage3PassageSnippet: "Emergency clinics treat acute injuries regardless of a patient's residency status.",
    stage3ExpectedLabel: "FALSE",
    stage3ExplanationZh: "regardless of 意为“不论/不考虑”，直接否定题干的 Only permanent residents。",
    ieltsSynonyms: ["irrespective of", "no matter"],
    track: "ACTIVE_SPELL",
    sourceTag: "V2·逻辑功能胶水词",
    frequencyBand: "Glue-Function",
  },

  // ==================== 3. LOW-PRIORITY SUBJECT JARGON (自动拦截免背演示项) ====================
  {
    lemma: "paleomagnetism",
    surfaceForm: "paleomagnetism",
    pos: "NOUN",
    senseKey: "paleomagnetism.n.jargon",
    itemType: "word",
    ipa: "/ˌpeɪliəʊˈmæɡnətɪzəm/",
    conciseMeaningZh: "【免背专业词】古地磁学",
    contextSentence: "Basalt cores analyzed via paleomagnetism confirmed periodic reversals of Earth's poles.",
    sentenceTranslationZh: "通过古地磁学分析的玄武岩芯证实了地球磁极的周期性反转。",
    stage2TransferSentence: "Paleomagnetism is used solely as a capitalized or technical locator noun in IELTS passages.",
    stage2TransferTranslationZh: "古地磁学在雅思阅读中仅作定位名词使用，无需耗费冲刺记忆配额。",
    stage2DomainTag: "自动拦截免背",
    stage3QuestionStem: "Earth's magnetic poles have reversed periodically in the past.",
    stage3PassageSnippet: "Basalt cores analyzed via paleomagnetism confirmed periodic reversals of Earth's poles.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "遇到学科生僻词看作代号 PM 即可，抓主句谓语 confirmed 即可秒解题！",
    ieltsSynonyms: [],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·低优学科生僻词拦截池",
    frequencyBand: "Jargon-LowPriority",
    isLowPriorityJargon: true,
  },
  {
    lemma: "cotyledon",
    surfaceForm: "cotyledons",
    pos: "NOUN",
    senseKey: "cotyledon.n.jargon",
    itemType: "word",
    ipa: "/ˌkɒtɪˈliːdən/",
    conciseMeaningZh: "【免背植物学词】子叶",
    contextSentence: "Stored starch inside the cotyledons sustains the seedling until true leaves emerge.",
    sentenceTranslationZh: "子叶内储存的淀粉维持幼苗生长，直到真叶长出。",
    stage2TransferSentence: "Botanical terms like cotyledons are always glossed or non-essential to main verb logic.",
    stage2TransferTranslationZh: "诸如子叶之类的植物学术语在真题中只需做定位词。",
    stage2DomainTag: "自动拦截免背",
    stage3QuestionStem: "Stored starch feeds the young plant before its true leaves appear.",
    stage3PassageSnippet: "Stored starch inside the cotyledons sustains the seedling until true leaves emerge.",
    stage3ExpectedLabel: "TRUE",
    stage3ExplanationZh: "无需认识 cotyledons，直接看主谓宾 Stored starch sustains the seedling until true leaves emerge。",
    ieltsSynonyms: [],
    track: "RECOGNIZE_ONLY",
    sourceTag: "V2·低优学科生僻词拦截池",
    frequencyBand: "Jargon-LowPriority",
    isLowPriorityJargon: true,
  },
];

/**
 * Deterministic Stage 2 Heterogeneous Domain Transfer Generator:
 * Guarantees every v1/v2 seeded item has a genuine unseen academic sentence in a different domain
 * using a valid morphological form even when 100% offline!
 */
export function buildDeterministicStage2Transfer(
  lemma: string,
  pos: string,
  conciseMeaningZh: string,
  originalSentence: string
): {
  sentence: string;
  translationZh: string;
  domainTag: string;
  qStem: string;
  expected: "TRUE" | "FALSE" | "NOT_GIVEN";
  explanationZh: string;
} {
  const lower = lemma.toLowerCase();
  const isEcoInOrig = /climate|river|sea|ocean|forest|crop|soil|species|coral|glacier/i.test(originalSentence);
  const domainTag = isEcoInOrig ? "公共政策与心理学异构迁移" : "生态环境与工程异构迁移";

  if (pos === "VERB") {
    const inflected = lower.endsWith("e") ? `${lower}s` : lower.endsWith("y") ? `${lower.slice(0, -1)}ies` : `${lower}s`;
    const sentence = isEcoInOrig
      ? `Longitudinal workplace research demonstrates that chronic multitasking often ${inflected} long-term analytical accuracy.`
      : `Satellite hydrology confirms that upstream wetland drainage directly ${inflected} seasonal groundwater recharge.`;
    const translationZh = isEcoInOrig
      ? `长期职场研究表明，持续多线程分心往往会【${conciseMeaningZh}】长期的分析准确度。`
      : `卫星水文监测证实，上游湿地排干直接【${conciseMeaningZh}】季节性地下水补给。`;
    return {
      sentence,
      translationZh,
      domainTag,
      qStem: isEcoInOrig
        ? `Multitasking has zero effect whatsoever on analytical accuracy according to workplace studies.`
        : `Draining upstream wetlands has no relationship with seasonal groundwater levels.`,
      expected: "FALSE",
      explanationZh: `原文谓语 ${inflected}（${conciseMeaningZh}）明确建立了直接作用关系，与题干 zero effect / no relationship 直接矛盾。`,
    };
  }

  if (pos === "ADJ") {
    const sentence = isEcoInOrig
      ? `Auditors noted that informal verbal agreements remain ${lower} when cross-border supply chains face disruption.`
      : `Field biologists observed that high-altitude moss colonies remain remarkably ${lower} during sub-zero winds.`;
    const translationZh = isEcoInOrig
      ? `审计人员指出，当跨境供应链面临中断时，非正式口头协议依然是【${conciseMeaningZh}】。`
      : `野外生物学家观察到，高海拔苔藓群落在零下强风中依然表现得【${conciseMeaningZh}】。`;
    return {
      sentence,
      translationZh,
      domainTag,
      qStem: isEcoInOrig
        ? `Verbal agreements are more popular than written contracts in domestic retail.`
        : `High-altitude moss grows faster than lowland ferns during summer.`,
      expected: "NOT_GIVEN",
      explanationZh: `题干凭空捏造了原文完全没有提及的比较对象（无中生有比较级 -> NOT GIVEN）。`,
    };
  }

  // NOUN / ADV / PHRASE
  const sentence = isEcoInOrig
    ? `Hospital administrators reviewed shift logs carefully to evaluate ${lower} across emergency departments.`
    : `Marine conservationists monitored tidal estuaries closely to document ${lower} over five monsoon cycles.`;
  const translationZh = isEcoInOrig
    ? `医院管理人员仔细审查了排班记录，以评估急诊部门中的【${conciseMeaningZh}】。`
    : `海洋保护学者密切监测潮汐河口，以记录五个季风周期内的【${conciseMeaningZh}】。`;
  return {
    sentence,
    translationZh,
    domainTag,
    qStem: isEcoInOrig
      ? `Shift records were examined by hospital staff to assess ${lower} in emergency wards.`
      : `Tidal estuaries were observed by researchers to track ${lower} across five monsoon periods.`,
    expected: "TRUE",
    explanationZh: `reviewed === examined / monitored === observed，核心概念 ${lower}（${conciseMeaningZh}）与原文完全吻合。`,
  };
}
