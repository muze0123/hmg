import { PENDING_EXECUTION_EXAMPLES, pendingCertificateTemplateId } from '../../task-execution/data/pendingExamples';
import { createApprovalFlowExamples, approvalExampleEvents, approvalExampleNames } from '../../../shared/approvalFlowExamples';
import type { ApprovalFlow } from '../../../shared/approvalFlow';
import { REFERENCE_FIELDS, snapshotReferences } from '../../../shared/executionDependencies';
import { fixtureRegulationScope, regulationCatalog } from '../../projects/data/regulationCatalog';
import { MOCK_CURRENT_USER as demoActor } from '../../projects/data/projects';
import { fixtureRegulationTemplateId } from './regulationMatching';
import { ref, watch } from 'vue';

const types = ['vehicle', 'technical', 'testing', 'report', 'certificate'] as const;
const localApproval = import.meta.env.VITE_HMG_API_ENABLED !== 'true' && import.meta.env.VITE_HMG_WORKFLOW_ENABLED !== 'true';
const templateNames: Record<string, readonly string[]> = {
  "vehicle": [
    "乘用车基础配置填写模版",
    "商用车参数填写模版",
    "乘用车量产参数填写模版",
    "商用车变更配置填写模版",
    "乘用车选装配置填写模版",
    "商用车选装配置填写模版",
    "乘用车变更参数填写模版"
  ],
  "technical": [
    "车辆基本参数技术资料模版",
    "制动系统技术资料模版",
    "电磁兼容技术资料模版",
    "动力系统技术资料模版",
    "灯光装置技术资料模版",
    "车辆安全技术资料模版",
    "排放控制技术资料模版"
  ],
  "testing": [
    "车辆基本参数测试记录模版",
    "制动性能测试记录模版",
    "电磁兼容测试记录模版",
    "动力性能测试记录模版",
    "灯光性能测试记录模版",
    "车辆安全测试记录模版",
    "排放检测记录模版"
  ],
  "report": [
    "车辆基本参数报告模版",
    "制动性能试验报告模版",
    "电磁兼容试验报告模版",
    "动力性能试验报告模版",
    "灯光性能试验报告模版",
    "车辆安全评估报告模版",
    "排放检验报告模版"
  ],
  "certificate": [
    "车辆型式认证证书模版",
    "制动系统认证证书模版",
    "电磁兼容认证证书模版",
    "动力系统认证证书模版",
    "灯光装置认证证书模版",
    "车辆安全认证证书模版",
    "排放认证证书模版"
  ]
};

const descriptions: Record<string, string> = {
  vehicle: '车型配置字段结构',
  technical: '技术资料字段结构',
  testing: '测试记录字段结构',
  report: '报告字段结构',
  certificate: '证书字段结构',
};

/**
 * 2026-11-16 用户裁决：5 个类型 tab 统一一套契约
 * （13 列、11 筛选、5 态模版状态、状态化行操作、导入 / 导出、视角切换）。
 */
/** 模版状态机（5 态）：待提交 → 审批中 → 已完成 / 已驳回 → 已撤回。code → 外观由 statusRole 解析。 */
export const TEMPLATE_STATUS_CODES = ['submitting', 'reviewing', 'completed', 'rejected', 'withdrawn'] as const;
/** 适用区域 / 国家 / 车辆类型枚举。记录只存 code，显示文案由 templates.regions / countries / vehicleTypes 提供。 */
export const TEMPLATE_REGION_CODES = ['asia', 'europe', 'northAmerica', 'southAmerica', 'africa', 'oceania'] as const;

/**
 * 区域 → 适用国家 code（2026-11-23 用户裁决：筛选条件的适用区域与适用国家联动）。
 * 这是联动的唯一数据源：未选区域时国家下拉返回全部；选了区域后只返回该区域的国家；
 * 先选国家后选区域时，由页面据此判定已选国家是否仍合法（合法保留、非法清除）。
 * 欧洲额外包含区域级适用项「欧盟」(eu)。每个区域首位国家保持原有 mock 代表值，兼容既有数据。
 */
export const TEMPLATE_REGION_COUNTRY_MAP: Record<string, readonly string[]> = {
  asia: [
    'china', 'japan', 'korea', 'india', 'singapore', 'thailand',
    'malaysia', 'indonesia', 'vietnam', 'philippines', 'saudiArabia',
    'unitedArabEmirates', 'turkey',
  ],
  europe: [
    'germany', 'eu', 'france', 'uk', 'italy', 'spain', 'netherlands',
    'sweden', 'switzerland', 'poland', 'belgium', 'austria',
  ],
  northAmerica: ['usa', 'canada', 'mexico'],
  southAmerica: ['brazil', 'argentina', 'chile', 'colombia'],
  africa: ['egypt', 'southAfrica', 'nigeria', 'kenya', 'morocco'],
  oceania: ['australia', 'newZealand'],
};

/** 全部国家 code（未选区域时国家下拉的选项来源），按映射顺序去重。 */
export const TEMPLATE_COUNTRY_CODES: readonly string[] = [
  ...new Set(Object.values(TEMPLATE_REGION_COUNTRY_MAP).flat()),
];
export const TEMPLATE_VEHICLE_TYPE_CODES = ['m1n1', 'n2n3', 'm2m3'] as const;
/** 法规编号为业务原文，不进翻译字典。 */
export const TEMPLATE_REGULATIONS = regulationCatalog.map(row => row.code);
export const REGULATION_REGION_COUNTRY_MAP = Object.fromEntries(
  regulationCatalog.map(({ code, region, country }) => [code, { region, country }]),
);
/** 根据法规取区域；未知法规返回空（编辑器据此禁用区域/国家）。 */
export function regulationRegionOf(law: string): string {
  return REGULATION_REGION_COUNTRY_MAP[law]?.region || '';
}
/** 根据法规 + 区域取国家；未知法规返回空。 */
export function regulationCountryOf(law: string, region: string): string {
  if (!region || regulationRegionOf(law) !== region) return '';
  return REGULATION_REGION_COUNTRY_MAP[law]?.country || '';
}
/** 与 user profile 的当前用户一致，用于导入 / 复制 / 编辑时写入创建人与更新人。 */
export const MOCK_CURRENT_USER = demoActor.name;
const PEOPLE = ['张三', '李四', '王五', '赵六'];
/** 每个类型 7 条：覆盖 5 态，保留 2 条 completed 供分项执行抽屉引用。 */
const STATUS_CYCLE = ['submitting', 'reviewing', 'completed', 'rejected', 'withdrawn', 'reviewing', 'completed'] as const;

export const CONFIG_ITEM_MAX_LENGTH = 2000;

export interface Entry { fieldIdentifier?: string; meaning?: string; unit?: string; applicability?: string; id: string; name: string; format: string; note: string; columns?: string[]; number?: string; tag?: string; partsCertificate?: string; vehicle?: string; technical?: string; testing?: string; report?: string }
export interface TemplateRecord {
  approvalFlow?: ApprovalFlow;
  disabled?: boolean;
  referenceSnapshots?: Partial<Record<'refVehicle' | 'refTechnical' | 'refTesting' | 'refReport', TemplateRecord>>;
  // 使用记录视图派生字段
  project?: string; user?: string; used?: string;
  id: string;
  type: string;             // 模版类型 code（车型配置 / 技术资料 / 测试记录 / 报告 / 证书）
  name: string;
  description: string;
  regulation: string;       // 法规编号
  region: string;           // 适用区域 code
  country: string;          // 适用国家 code
  vehicleType: string;      // 适用车辆类型 code
  history?: TemplateRecord[];
  events?: { action: string; actor: string; time: string; opinion?: string }[];
  regulationType?: string;
  baseVersion?: string;
  versionNote?: string;
  version: string;          // 最新版本号
  status: string;           // 模版状态 code
  createdBy: string;        // 创建人
  created: string;          // 创建时间
  updatedBy: string;        // 更新人
  updated: string;          // 更新时间
  submitter: string;        // 提交人（业务原文）
  reviewer?: string;        // 审批人（业务原文）：审批中行按 submitter/reviewer 身份决定操作列（撤回/审批/三键）
  entries: Entry[];
  // 模版级引用（2026-11-23 用户裁决）：存被引用的已完成模版 id；配置项字段存该模版内 Entry.id。
  refVehicle?: string;      // 技术资料 → 引用车型配置
  refTechnical?: string;    // 测试记录 / 报告 / 证书 → 引用技术资料
  refTesting?: string;      // 报告 → 引用测试记录（证书不使用）
  refReport?: string;       // 证书 → 引用报告
}

/** 模版类型 → 需要的模版级引用字段；配置项字段列与之一一对应（技术资料引用车型配置有特殊 key）。 */
export const TEMPLATE_REFERENCE_KEYS: Record<string, readonly string[]> = {
  vehicle: [],
  technical: ['refVehicle'],
  testing: ['refTechnical'],
  report: ['refTechnical', 'refTesting'],
  certificate: ['refTechnical', 'refReport'],
};

/** 模版级引用字段 → 对应的配置项字段列 key。 */
export const REF_TO_FIELD_KEY: Record<string, string> = {
  refVehicle: 'vehicle',
  refTechnical: 'technical',
  refTesting: 'testing',
  refReport: 'report',
};
/** 模版级引用字段 → 被引用的模版类型（下拉选项来源）。 */
export const REF_KEY_TO_TYPE: Record<string, string> = {
  refVehicle: 'vehicle',
  refTechnical: 'technical',
  refTesting: 'testing',
  refReport: 'report',
};
/** 配置项字段列 key → 模版级引用字段（用于判定禁用与提示）。 */
export const FIELD_TO_REF_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(REF_TO_FIELD_KEY).map(([ref, field]) => [field, ref]),
);

/** Only preloaded fixtures receive these authored example histories. Never infer API audit events
 * from a terminal status: a future server contract must supply its own actor/time/opinion records. */
export function fixtureEvents(status: string, day: string, creator: string, updater: string, submitter: string): NonNullable<TemplateRecord['events']> {
  const events: NonNullable<TemplateRecord['events']> = [
    { action: 'created', actor: creator, time: `2025-11-${day} 09:00:00` },
    { action: 'draft', actor: creator, time: `2025-11-${day} 09:30:00` },
  ];
  if (status === 'submitting') return events;
  events.push({ action: 'submitted', actor: submitter, time: `2025-11-${day} 10:00:00` });
  if (status === 'completed' || status === 'rejected') {
    events.push({ action: status === 'completed' ? 'approved' : 'rejected', actor: updater,
      time: `2025-12-${day} 15:00:00`,
      opinion: status === 'completed' ? '配置项及适用范围已核对，审批通过。' : '请完善配置项及版本说明后重新提交。' });
  } else if (status === 'withdrawn') {
    events.push({ action: 'withdraw', actor: updater, time: `2025-12-${day} 15:00:00` });
  }
  return events;
}

/**
 * 模块级 typed mock，接入 API 前由前端持有。
 * 记录存枚举 code（状态 / 类型 / 区域 / 国家 / 车辆类型），展示文案由页面层翻译；
 * 编号、名称、描述、版本号、人名与日期为业务原文。
 * 状态 → 行操作、审批视角、筛选与排序均以这里的字段为唯一数据源。
 */
export const templateRecords = ref<TemplateRecord[]>(types.flatMap((type, index) =>
  Array.from({ length: 7 }, (_, n) => {
    const day = String(2 + n * 3).padStart(2, '0');
    /**
     * 2026-12-16 用户裁决：region/country 取决于本模版 regulation（REGULATION_REGION_COUNTRY_MAP），
     * 同法规模版共享同一区域与国家，与编辑器「选法规后带出区域/国家」的联动口径一致。
     * testing/report/certificate 的法规与引用链源头（TPL-2-{3|7}）保持一致。
     */
    const refNumber = n >= 4 ? 7 : 3;
    const regulationValue = (['testing', 'report', 'certificate'] as string[]).includes(type)
      ? TEMPLATE_REGULATIONS[(refNumber - 1) % TEMPLATE_REGULATIONS.length]!
      : type === 'vehicle' ? '' // 车型配置无「法规编号」字段（2026-12-22 裁决：列表 + 新增/编辑/详情全部去掉）
      : TEMPLATE_REGULATIONS[n % TEMPLATE_REGULATIONS.length]!;
    const scope = type === 'vehicle'
      ? undefined
      : REGULATION_REGION_COUNTRY_MAP[regulationValue] || { region: TEMPLATE_REGION_CODES[0], country: TEMPLATE_REGION_COUNTRY_MAP[TEMPLATE_REGION_CODES[0]]![0]! };
    const region = scope ? scope.region : TEMPLATE_REGION_CODES[n % TEMPLATE_REGION_CODES.length]!;
    const country = scope ? scope.country : TEMPLATE_REGION_COUNTRY_MAP[region]![0]!;
    /**
     * 模版级引用（2026-11-23 引入；2026-12-16 用户裁决改法）：testing/report/certificate
     * 的引用字段仍指向 completed 模版，但法规编号恢复手选，不再由 refTechnical 派生。
     * 引用目标固定：technical=TPL-2-3/2-7，testing=TPL-3-3/3-7，report=TPL-4-3/4-7，
     * vehicle=TPL-1-3/1-7。两类已完成模版必须引用不同的技术资料模版，
     * 否则执行抽屉新增第二行时，同法规模版会被占用规则全部禁用，导致无法再选择模版。
     */
    const technicalRef = `TPL-2-${refNumber}`;
    const testingRef = `TPL-3-${refNumber}`;
    const reportRef = `TPL-4-${refNumber}`;
    const vehicleRef = `TPL-1-${refNumber}`;
    const refFields = type === 'technical' ? { refVehicle: vehicleRef }
      : type === 'testing' ? { refTechnical: technicalRef }
      : type === 'report' ? { refTechnical: technicalRef, refTesting: testingRef }
      : type === 'certificate' ? { refTechnical: technicalRef, refReport: reportRef }
      : {};
    return {
      id: `TPL-${index + 1}-${n + 1}`,
      type,
      name: templateNames[type]![n]!,
      description: `${descriptions[type]} ${String(n + 1).padStart(2, '0')}`,
      regulation: regulationValue,
      ...refFields,
      region,
      country,
      vehicleType: TEMPLATE_VEHICLE_TYPE_CODES[n % TEMPLATE_VEHICLE_TYPE_CODES.length]!,
      version: ['V1.0.0', 'V1.2.0', 'V2.0.0'][n % 3]!,
      status: STATUS_CYCLE[n]!,
      createdBy: PEOPLE[n % PEOPLE.length]!,
      created: `2025-11-${day}`,
      updatedBy: PEOPLE[(n + 1) % PEOPLE.length]!,
      updated: `2025-12-${day}`,
      submitter: n === 5 ? '李四' : MOCK_CURRENT_USER,
      reviewer: MOCK_CURRENT_USER,
      events: fixtureEvents(STATUS_CYCLE[n]!, day, PEOPLE[n % PEOPLE.length]!, MOCK_CURRENT_USER, n === 5 ? '李四' : MOCK_CURRENT_USER),
      entries: type === 'vehicle' ? [
        { id: `vehicle-${n}-model`, number: '01', name: '销售版本', format: 'text', note: '', tag: 'TAG-SALES' },
        { id: `vehicle-${n}-market`, number: '02', name: '销售区域', format: 'text', note: '', tag: 'TAG-SALES' },
        { id: `vehicle-${n}-sales`, number: '03', name: '销售说明', format: 'rich', note: '', tag: 'TAG-SALES' },
        { id: `vehicle-${n}-mass`, number: '04', name: '整备质量（kg）', format: 'number', note: '', tag: 'TAG-PROJECT' },
        { id: `vehicle-${n}-dimensions`, number: '05', name: '外廓尺寸', format: 'table', note: '', tag: 'TAG-PROJECT', columns: ['尺寸项目', '数值（mm）'] },
        { id: `vehicle-${n}-description`, number: '06', name: '项目说明', format: 'rich', note: '', tag: 'TAG-PROJECT' },
      ] : type === 'technical' ? [
        { id: `technical-${n}-mass`, number: '01', name: '整备质量（kg）', format: 'number', note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
        { id: `technical-${n}-dimensions`, number: '02', name: '外廓尺寸', format: 'table', note: '', tag: 'TAG-PROJECT', partsCertificate: 'no', columns: ['尺寸项目', '数值（mm）'] },
        { id: `technical-${n}-description`, number: '03', name: '技术说明', format: 'rich', note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
        { id: `technical-${n}-version`, number: '04', name: '产品版本', format: 'text', note: '', tag: 'TAG-SALES', partsCertificate: 'yes' },
      ] : type === 'testing' ? [
        { id: `testing-${n}-project`, number: '01', name: '试验项目', format: 'text', technical: technicalRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
        { id: `testing-${n}-method`, number: '02', name: '试验方法', format: 'rich', technical: technicalRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
        { id: `testing-${n}-measurement`, number: '03', name: '测量值', format: 'number', technical: technicalRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'yes' },
        { id: `testing-${n}-conditions`, number: '04', name: '试验条件', format: 'table', columns: ['参数', '结果'], technical: technicalRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
        { id: `testing-${n}-sequence`, number: '05', name: '有序编号', format: 'ordered', technical: technicalRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
      ] : type === 'report' ? [
        { id: `report-${n}-scope`, number: '01', name: '报告范围', format: 'text', technical: technicalRef, testing: testingRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
        { id: `report-${n}-analysis`, number: '02', name: '分析说明', format: 'rich', technical: technicalRef, testing: testingRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
        { id: `report-${n}-result`, number: '03', name: '结果明细', format: 'table', columns: ['项目', '结果'], technical: technicalRef, testing: testingRef, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
      ] : type === 'certificate' ? [
        { id: `certificate-${n}-scope`, number: '01', name: '认证范围', format: 'text', report: `report-${refNumber}-scope`, note: '', tag: 'TAG-PROJECT', partsCertificate: 'yes' },
        { id: `certificate-${n}-description`, number: '02', name: '认证说明', format: 'rich', technical: `technical-${refNumber}-description`, note: '', tag: 'TAG-PROJECT', partsCertificate: 'no' },
      ] : [],
    };
  })));

// 保留既有模版编号，每类提供一条可由王建国撤回或审批的记录。
for (const [index, type] of types.entries()) {
  const base = templateRecords.value.find(row => row.type === type && row.id === `TPL-${index + 1}-2`);
  if (!base) continue;
  const both = JSON.parse(JSON.stringify(base)) as TemplateRecord;
  both.id = `TPL-${index + 1}-8`;
  both.name = `${both.name} · 双身份审批示例`;
  both.submitter = MOCK_CURRENT_USER;
  both.reviewer = MOCK_CURRENT_USER;
  both.events = fixtureEvents('reviewing', '24', both.createdBy, MOCK_CURRENT_USER, MOCK_CURRENT_USER);
  both.history = [];
  both.baseVersion = '';
  both.version = 'V1.0.0';
  templateRecords.value.push(both);
}


// Approved, explicitly linked applicability fixtures for main-task regulation inheritance.
// Existing template records and user edits remain intact; only new deterministic fixture IDs are added.
const legacyFixtureNames = new Map<string, { legacy: string; name: string }>();
export function repairFixtureTemplateNames(records: TemplateRecord[]) {
  for (const record of records) {
    const known = legacyFixtureNames.get(record.id);
    if (known && record.name === known.legacy) record.name = known.name;
  }
}
for (const law of regulationCatalog) {
  for (const type of ['technical', 'testing', 'report', 'certificate']) {
    const base = templateRecords.value.find(row => row.type === type && row.status === 'completed')!;
    for (let variant = 1; variant <= (type === 'technical' ? 2 : 1); variant++) {
      const record: TemplateRecord = JSON.parse(JSON.stringify(base));
      record.id = fixtureRegulationTemplateId(type, law.id, variant);
      record.name = `${base.name}${variant === 2 ? ' Ⅱ' : ''}`;
      legacyFixtureNames.set(record.id, { legacy: `${law.id} · ${record.name}`, name: record.name });
      record.region = law.region; record.country = law.country; record.regulation = law.id;
      record.history = []; record.baseVersion = ''; record.version = 'V1.0.0';
      if (type !== 'technical') record.refTechnical = fixtureRegulationTemplateId('technical', law.id);
      if (type === 'report') record.refTesting = fixtureRegulationTemplateId('testing', law.id);
      if (type === 'certificate') record.refReport = fixtureRegulationTemplateId('report', law.id);
      record.entries = record.entries.map((entry, index) => ({ ...entry, fieldIdentifier: entry.fieldIdentifier || entry.id, id: `${record.id}-field-${index + 1}` }));
      if (type === 'testing') {
        for (const field of record.entries) delete field.technical;
        record.entries[1]!.technical = `${record.refTechnical}-field-3`;
        record.entries[2]!.partsCertificate = 'no';
      }
      if (type === 'report') {
        for (const field of record.entries) { delete field.technical; delete field.testing; }
        record.entries[1]!.technical = `${record.refTechnical}-field-3`;
      }
      if (type === 'certificate') {
        // Fixture fields point at the cloned source fields, whose IDs differ from the base template.
        record.entries[0]!.report = `${record.refReport}-field-1`;
        record.entries[1]!.technical = `${record.refTechnical}-field-3`;
      }
      if (law.example) {
        const number=law.id.slice(-3);
        const label=type==='technical'?'技术资料':type==='testing'?'测试记录':type==='report'?'报告':'证书';
        record.name=`${label}填写模版${variant===2?' Ⅱ':''}`;
        legacyFixtureNames.set(record.id, { legacy: `法规${number}${label}填写模版${variant===2?' Ⅱ':''}`, name: record.name });
        if(type==='technical')record.entries[2]!.fieldIdentifier=`TECHNICAL-${law.id}-DESCRIPTION`;
        if(type==='report'){record.entries[1]!.name=`法规${number}技术资料引用`;record.entries[1]!.note=`自动引用${law.id}已审批通过的技术资料内容`;}
        if(type==='report')record.entries.push({id:`${record.id}-field-4`,fieldIdentifier:`REPORT-${law.id}-CONCLUSION`,number:'04',name:`法规${number}符合性结论`,format:'text',tag:'TAG-PROJECT',note:'填写当前法规的独立符合性结论'});
      }
      templateRecords.value.push(record);
    }
  }
}

const completedExampleLaws = ['GB-2024-001', 'EU-2023-011', 'EU-2024-002'] as const;
const completedExampleTopics = ['基础参数', '量产验证', '配置变更', '产品准入', '年度核查', '一致性检查', '型式验证', '技术评审', '合规复核', '项目归档'] as const;
const exampleTypeLabels = { vehicle: '车型配置', technical: '技术资料', testing: '测试记录', report: '报告', certificate: '证书' } as const;

const completedExampleId = (type: string, day: string) => `TPL-COMPLETED-${type}-${day}`;

export const completedFilingExamples = localApproval ? types.flatMap(type =>
  completedExampleTopics.map((topic, index): TemplateRecord => {
    const law = completedExampleLaws[index % completedExampleLaws.length]!;
    const sourceId = type === 'vehicle' ? 'TPL-1-3' : fixtureRegulationTemplateId(type, law);
    const source = templateRecords.value.find(row => row.id === sourceId)!;
    const record = JSON.parse(JSON.stringify(source)) as TemplateRecord;
    const day = String(index + 1).padStart(2, '0');
    record.id = completedExampleId(type, day);
    record.name = `${topic}${exampleTypeLabels[type]}填写模版`;
    record.version = 'V1.0.0';
    record.baseVersion = '';
    record.history = [];
    record.created = `2025-11-${day}`;
    record.updated = `2025-12-${day}`;
    record.createdBy = record.updatedBy = record.submitter = record.reviewer = MOCK_CURRENT_USER;
    record.events = fixtureEvents('completed', day, MOCK_CURRENT_USER, MOCK_CURRENT_USER, MOCK_CURRENT_USER);
    record.entries = record.entries.map((entry, fieldIndex) => ({
      ...entry, id: `${record.id}-field-${fieldIndex + 1}`, fieldIdentifier: entry.fieldIdentifier ?? entry.id,
    }));
    // Keep each topic’s upstream execution dependencies on the corresponding example versions.
    for (const reference of REFERENCE_FIELDS) {
      if (!record[reference]) continue;
      const upstream = templateRecords.value.find(row => row.id === record[reference])!;
      record[reference] = completedExampleId(upstream.type, day);
      const key = REF_TO_FIELD_KEY[reference] as 'vehicle' | 'technical' | 'testing' | 'report';
      for (const entry of record.entries) {
        if (!entry[key]) continue;
        const index = upstream.entries.findIndex(field => field.id === entry[key]);
        if (index >= 0) entry[key] = `${record[reference]}-field-${index + 1}`;
      }
    }
    return record;
  }),
) : [];
templateRecords.value.push(...completedFilingExamples);

// Explicit local acceptance records; connected datasets are supplied by the service.
if(import.meta.env.VITE_HMG_API_ENABLED !== 'true' && import.meta.env.VITE_HMG_WORKFLOW_ENABLED !== 'true') {
 for(const type of types) {
  const source=templateRecords.value.find(row=>row.type===type && row.status==='completed')!;
  const prefix=({vehicle:'车型配置',technical:'技术资料',testing:'测试记录',report:'报告',certificate:'证书'} as Record<string,string>)[type];
  createApprovalFlowExamples({ id: demoActor.accountId, name: demoActor.name }).forEach((example,index)=>{
   const row=JSON.parse(JSON.stringify(source)) as TemplateRecord;
   row.id=`TPL-FLOW-${type}-${example.key}`;row.name=`${prefix}${approvalExampleNames[index]}模版`;
   row.history=[];row.approvalFlow=structuredClone(example.flow);row.events=approvalExampleEvents(example.flow);
   row.status=example.status==='active'?'reviewing':example.status==='approved'?'completed':example.status;
   row.submitter=MOCK_CURRENT_USER;row.reviewer=MOCK_CURRENT_USER;row.created=example.flow.rounds[0]!.submittedAt;row.updated=example.flow.rounds.at(-1)!.endedAt??example.flow.rounds.at(-1)!.submittedAt;
   templateRecords.value.push(row);
  });
 }
}
try {
  const saved = JSON.parse(localStorage.getItem('hmg-template-governance-v1') || 'null');
  if (Array.isArray(saved)) for (const row of saved) {
    if (!row?.id || !Array.isArray(row.entries)) continue;
    const index = templateRecords.value.findIndex(item => item.id === row.id);
    if (index >= 0) templateRecords.value[index] = row;
    else templateRecords.value.push(row);
  }
} catch { /* Existing records remain readable when browser storage is unavailable. */ }
try { const deleted = JSON.parse(localStorage.getItem('hmg-template-deleted-v1') || '[]'); if (Array.isArray(deleted)) templateRecords.value = templateRecords.value.filter(row => !deleted.includes(row.id)); } catch { /* Ignore invalid tombstone data. */ }
// These pending certificate examples retain both upstream bindings while leaving their description writable.
for (const law of new Set(PENDING_EXECUTION_EXAMPLES.filter(row=>row.module==='certificates').map(row=>fixtureRegulationScope(row.project).regulations[0]!))) {
  const id = pendingCertificateTemplateId(law);
  legacyFixtureNames.set(id, { legacy: `${law} · 证书说明填写模板`, name: '证书说明填写模板' });
  if (templateRecords.value.some(row=>row.id===id)) continue;
  const base = templateRecords.value.find(row=>row.id===fixtureRegulationTemplateId('certificate',law));
  if (!base) continue;
  const template: TemplateRecord = JSON.parse(JSON.stringify(base));
  template.id = id; template.name = '证书说明填写模板';
  template.history = []; template.events = [];
  template.entries = template.entries.map((entry,index)=>({...entry,id:`${id}-field-${index+1}`}));
  const description=template.entries.at(-1);
  if (description) { delete description.technical; delete description.testing; delete description.report; delete description.vehicle; }
  templateRecords.value.push(template);
}
// Freeze the existing approved dataset before any new version can alter a reference.
for (const row of templateRecords.value) {
  if (row.status !== 'completed' || row.referenceSnapshots) continue;
  try { row.referenceSnapshots = snapshotReferences(row, templateRecords.value).referenceSnapshots; } catch { /* Unresolvable legacy bindings remain unavailable for new tasks. */ }
}
repairFixtureTemplateNames(templateRecords.value);
watch(templateRecords, rows => { try { localStorage.setItem('hmg-template-governance-v1', JSON.stringify(rows.filter(row => !row.id.startsWith('TPL-PRACTICE-')))); } catch { /* Persistence is retried on the next edit. */ } }, { deep: true });

export function commitTemplateRecords(rows: TemplateRecord[]) {
  localStorage.setItem('hmg-template-governance-v1', JSON.stringify(rows.filter(row => !row.id.startsWith('TPL-PRACTICE-'))));
  templateRecords.value = rows;
}
